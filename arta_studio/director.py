"""Autonomous multi-scene video director for Simorgh Studio.

Turns one high-level sentence into a storyboard, animated scenes, transitions,
typography and an original soundtrack.  It is intentionally offline and does
not pretend to be a photorealistic text-to-video diffusion model.
"""

from __future__ import annotations

import hashlib
import math
import random
import re
import subprocess
import threading
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

from .config import TMP_DIR
from .creative_brief import design_for, fallback_titles, subject_brief, topic_category
from .film_design import render_designed_scene
from .media import MediaError, ProgressCallback, ffmpeg_exe, probe_media
from .motion import PALETTES, _background, _ease_out, _render_dimensions
from .music_synth import generate_music
from .text_utils import clean_text, draw_centered_lines, load_font, shape_fa, wrap_text


def _scene(
    layout: str,
    title: str,
    subtitle: str = "",
    *,
    eyebrow: str = "",
    bullets: list[str] | None = None,
    icon: str = "spark",
    palette: str = "violet",
    duration: float = 3.2,
    image_path: str | None = None,
    secondary_image: str | None = None,
    video_path: str | None = None,
    image_credit: str = "",
    style: int = 0,
    art_category: str = "",
    colors: tuple | None = None,
    variant: int = 0,
    type_scale: float = 1.0,
    motion_variant: int = 0,
) -> dict:
    return {
        "layout": layout,
        "title": title,
        "subtitle": subtitle,
        "eyebrow": eyebrow,
        "bullets": bullets or [],
        "icon": icon,
        "palette": palette,
        "duration": duration,
        "image_path": image_path,
        "secondary_image": secondary_image,
        "video_path": video_path,
        "image_credit": image_credit,
        "style": style,
        "art_category": art_category,
        "colors": colors,
        "variant": int(variant),
        "type_scale": float(type_scale),
        "motion_variant": int(motion_variant),
    }


def capabilities_storyboard() -> list[dict]:
    return [
        _scene("hero", "سیمرغ", "از یک جمله، تا یک ویدیوی کامل", eyebrow="AUTONOMOUS CREATIVE AGENT", icon="spark", palette="violet", duration=3.8),
        _scene("feature", "می‌فهمم", "فارسی · English · فرمان صوتی", eyebrow="01 / UNDERSTAND", icon="mic", palette="ocean", duration=3.0),
        _scene("cards", "می‌سازم و ادیت می‌کنم", "از ایده تا خروجی قابل انتشار", eyebrow="02 / CREATE", bullets=["موشن چندصحنه‌ای", "برش و زیرنویس", "ری‌فریم و حذف سکوت"], icon="layers", palette="violet", duration=3.8),
        _scene("feature", "می‌شنوم", "ریتم، بلندی، سکوت و رنگ صدا", eyebrow="03 / LISTEN", icon="wave", palette="ocean", duration=3.0),
        _scene("feature", "تصویر و لوگو می‌سازم", "پوستر · کاور · SVG و PNG", eyebrow="04 / DESIGN", icon="image", palette="sunset", duration=3.0),
        _scene("terminal", "ابزارها را به کار می‌گیرم", "Search · Music · FFmpeg · GitHub", eyebrow="05 / CONNECT", bullets=["search.web", "music.mix", "github.import"], icon="code", palette="gold", duration=3.6),
        _scene("outro", "یک دستور بده.", "SIMORGH STUDIO · LOCAL-FIRST", eyebrow="ساخته‌شده با سیمرغ", icon="logo", palette="violet", duration=3.4),
    ]


def _topic_from_prompt(prompt: str) -> str:
    text = clean_text(prompt)
    text = re.sub(
        r"\b(بساز|درست کن|تولید کن|create|make|generate)\b|یه |یک |ویدیو|ویدئو|کلیپ|موشن گرافیک|موشن‌گرافیک|خفن|حرفه‌ای|لوکس|با|از|در مورد|درباره|معرفی|کن|بکن",
        " ",
        text,
        flags=re.I,
    )
    text = re.sub(r"\s+", " ", text).strip(" .،:؛!؟")
    return text[:90] or "ایدهٔ تو"


def _fact_parts(fact: str, fallback: str) -> tuple[str, str]:
    fact = clean_text(fact)
    if not fact:
        return fallback, ""
    if len(fact) <= 58:
        return fact, ""
    clause = re.split(r"[،,:؛;\-–]", fact, maxsplit=1)[0].strip()
    if 12 <= len(clause) <= 58 and len(clause.split()) <= 9:
        title = clause
    else:
        words = fact.split()
        title = " ".join(words[: min(5, len(words))])
        if len(title) > 58:
            title = title[:57].rsplit(" ", 1)[0] + "…"
    subtitle = fact if len(fact) <= 175 else fact[:174].rsplit(" ", 1)[0] + "…"
    return title, subtitle


def _designed_scene(
    layout: str,
    title: str,
    subtitle: str,
    *,
    design: dict,
    category: str,
    eyebrow: str,
    bullets: list[str] | None = None,
    duration: float = 3.0,
    image: dict | None = None,
    secondary: dict | None = None,
    video: dict | None = None,
    style: int = 0,
    variant: int = 0,
    type_scale: float = 1.0,
    motion_variant: int = 0,
) -> dict:
    return _scene(
        layout,
        title,
        subtitle,
        eyebrow=eyebrow,
        bullets=bullets or [],
        icon="spark",
        palette="violet",
        duration=duration,
        image_path=(image or {}).get("path"),
        secondary_image=(secondary or {}).get("path"),
        video_path=(video or {}).get("path"),
        image_credit=(video or image or {}).get("source") or "",
        style=style,
        art_category=category,
        colors=(
            tuple(design.get("background") or (18, 18, 18)),
            tuple(design.get("panel") or (40, 40, 40)),
            tuple(design.get("accent") or (220, 80, 60)),
            tuple(design.get("ink") or (245, 245, 245)),
        ),
        variant=variant,
        type_scale=type_scale,
        motion_variant=motion_variant,
    ) | {"design": design, "visual_system": design.get("name")}


def _motion_storyboard(
    *,
    headline: str | None,
    subtitle: str | None,
    subject: str | None,
    research: dict,
    seed: int,
) -> list[dict]:
    topic = clean_text(subject or research.get("query") or "سیمرغ")[:90]
    title = clean_text(headline or topic)[:90]
    support = clean_text(subtitle or "")[:160]
    images = [item for item in (research.get("images") or []) if item.get("path")]
    category = topic_category(f"{topic} {support}")
    design = design_for(topic, category, seed)
    image = images[0] if images else None
    layouts = ["hero", "photo" if image else "art", "outro"]
    durations = [1.4, 1.4, 1.2]
    scenes = []
    for index, (layout, duration) in enumerate(zip(layouts, durations)):
        scenes.append(
            _designed_scene(
                layout,
                title,
                support or topic,
                design=design,
                category=category,
                eyebrow=("SIMORGH / KINETIC TYPE", "02 / FORM & MOTION", "SIMORGH STUDIO")[index],
                duration=duration,
                image=image if index == 1 else None,
                style=(seed + index * 2) % 5,
            )
        )
    return scenes


def _research_storyboard(
    prompt: str,
    *,
    headline: str | None,
    subject: str | None,
    research: dict,
    seed: int,
) -> list[dict]:
    """Build a subject-specific film with a distinct editorial system."""
    if research.get("motion_mode"):
        return _motion_storyboard(
            headline=headline,
            subtitle=clean_text(str(research.get("subtitle") or "")),
            subject=subject,
            research=research,
            seed=seed,
        )

    topic = clean_text(subject or str(research.get("query") or "") or _topic_from_prompt(prompt))[:90]
    topic_seed = int(hashlib.sha256(topic.encode("utf-8")).hexdigest()[:8], 16)
    title = clean_text(headline or topic)[:80]
    facts = [clean_text(item) for item in (research.get("facts") or []) if clean_text(item)]
    images = [item for item in (research.get("images") or []) if item.get("path")]
    video_assets = [item for item in (research.get("video_assets") or []) if item.get("path")]
    sources = research.get("sources") or []
    category = topic_category(f"{topic} {prompt}")
    brief = research.get("brief") or subject_brief(topic, prompt, facts)
    design = design_for(topic, category, topic_seed)
    design_id = str(design.get("id"))
    frames = list(brief.get("frames") or []) or fallback_titles(topic)
    while len(frames) < 5:
        frames.extend(fallback_titles(topic))

    capability_request = any(
        word in prompt for word in ("قابلیت", "خودت", "خودتو", "خودش", "خودشو", "آرتا", "سیمرغ")
    ) and any(word in prompt for word in ("معرفی", "قابلیت", "خودت", "خودتو"))
    if capability_request:
        scenes = capabilities_storyboard()
        capability_design = design_for("Simorgh capabilities", "tech", topic_seed)
        for index, scene in enumerate(scenes):
            scene["design"] = capability_design
            scene["visual_system"] = capability_design.get("name")
            scene["colors"] = (
                tuple(capability_design["background"]),
                tuple(capability_design["panel"]),
                tuple(capability_design["accent"]),
                tuple(capability_design["ink"]),
            )
            scene["art_category"] = "tech"
            scene["style"] = index
            if images and index in {1, 3, 4}:
                image = images[(index - 1) % len(images)]
                scene["layout"] = "split" if index % 2 else "photo"
                scene["image_path"] = image.get("path")
                scene["image_credit"] = image.get("source") or ""
        if headline:
            scenes[0]["title"] = clean_text(headline)[:80]
            scenes[-1]["title"] = clean_text(headline)[:80]
        return scenes

    # Each film gets its own sequence of compositions.  The design system
    # controls colour/type, while this independent layout sampler controls
    # scene order, scene count and pacing, so two subjects never share a full
    # timeline just because they happen to use the same palette.
    image_openings = {
        "swiss": ["hero", "split", "photo"],
        "noir": ["photo", "hero", "split"],
        "blueprint": ["hero", "split", "photo"],
        "botanical": ["hero", "collage", "split"],
        "kinetic": ["hero", "split", "collage"],
        "desert": ["photo", "hero", "split"],
        "mono": ["hero", "photo", "split"],
        "violet": ["hero", "collage", "photo"],
        "cobalt": ["photo", "split", "hero"],
        "acid": ["hero", "photo", "split"],
        "rose": ["collage", "hero", "photo"],
        "sepia": ["photo", "hero", "split"],
    }
    body_pools = {
        "swiss": ["split", "chapter", "cards", "photo", "quote", "art"],
        "noir": ["photo", "quote", "split", "cards", "chapter", "art"],
        "blueprint": ["art", "split", "cards", "photo", "chapter", "quote"],
        "botanical": ["collage", "split", "photo", "cards", "quote", "art"],
        "kinetic": ["feature", "split", "collage", "photo", "cards", "quote"],
        "desert": ["photo", "split", "collage", "quote", "cards", "art"],
        "mono": ["photo", "split", "quote", "cards", "chapter", "art"],
        "violet": ["collage", "photo", "split", "quote", "cards", "feature"],
        "cobalt": ["photo", "split", "quote", "chapter", "cards", "art"],
        "acid": ["chapter", "photo", "cards", "split", "quote", "feature"],
        "rose": ["collage", "photo", "quote", "split", "cards", "art"],
        "sepia": ["photo", "chapter", "split", "quote", "cards", "art"],
    }
    rng = random.Random((topic_seed << 3) ^ seed ^ 0xA27A)
    if images:
        openings = image_openings.get(design_id, ["hero", "split", "photo"])
        hero_layout = openings[(topic_seed + seed) % len(openings)]
        if len(images) == 1 and hero_layout == "collage":
            hero_layout = "split"
        pool = list(body_pools.get(design_id, body_pools["swiss"]))
        if len(images) < 2 and "collage" in pool:
            pool.remove("collage")
    else:
        hero_layout = ["hero", "art", "chapter"][(topic_seed + seed) % 3]
        pool = ["art", "feature", "chapter", "cards", "quote"]
        if design_id in {"swiss", "mono", "blueprint", "acid"}:
            pool = ["chapter", "art", "cards", "feature", "quote", "art"]
        elif design_id in {"kinetic", "violet", "rose"}:
            pool = ["feature", "art", "quote", "cards", "chapter", "art"]
        # Keep order deterministic while removing duplicates.
        pool = list(dict.fromkeys(pool))
    body_count = max(3, min(len(pool), len(frames), 4 + (topic_seed + seed) % 3))
    body = rng.sample(pool, body_count)
    # Avoid a monotonous run of the same composition.
    for index in range(2, len(body)):
        if body[index] == body[index - 1] == body[index - 2]:
            alternatives = [item for item in pool if item != body[index]]
            if alternatives:
                body[index] = alternatives[(index + seed) % len(alternatives)]

    if images:
        photo_palette = _colors_from_photo(str(images[0].get("path")))
        if photo_palette:
            design = {
                **design,
                "accent": photo_palette[2] if design.get("dark") else photo_palette[1],
                "photo_palette": photo_palette,
            }

    composition = int(design.get("composition") or 0)
    type_variant = int(design.get("type_variant") or 0)
    base_type_scale = (0.90, 1.0, 1.08, 1.16)[type_variant % 4]
    hero_image = images[0] if images else None
    scenes: list[dict] = [
        _designed_scene(
            hero_layout,
            title,
            str(brief.get("lead") or topic),
            design=design,
            category=category,
            eyebrow=str(brief.get("eyebrow") or "SIMORGH / RESEARCH & DESIGN"),
            duration=(3.1, 3.5, 2.8, 3.9)[(composition + seed) % 4],
            image=hero_image,
            video=video_assets[0] if video_assets else None,
            style=seed % 5,
            variant=(composition + seed) % 12,
            type_scale=base_type_scale,
            motion_variant=int(design.get("motion_variant") or 0),
        )
    ]

    duration_by_layout = {
        "hero": 3.3, "photo": 4.1, "split": 3.5, "collage": 4.3,
        "chapter": 2.6, "cards": 4.5, "quote": 3.9, "art": 3.0,
        "feature": 3.2,
    }
    for index, layout in enumerate(body):
        frame_title, frame_subtitle = frames[index % len(frames)]
        if layout in {"photo", "split", "collage"} and not images and not video_assets:
            layout = "art"
        image = images[(index + 1) % len(images)] if images else None
        secondary = images[(index + 2) % len(images)] if len(images) > 1 else None
        video = None
        if video_assets and layout in {"photo", "split", "collage", "quote", "feature"} and index % 3 == 0:
            video = video_assets[(index // 3) % len(video_assets)]
        bullets: list[str] = []
        if layout == "cards":
            bullets = [item[:84] for item in facts[index:index + 3]]
            if len(bullets) < 3:
                bullets.extend([frame_title[:70], str(brief.get("lead") or topic)[:70]])
            bullets = list(dict.fromkeys(bullets))[:3]
        if layout == "quote_graphic":
            layout = "quote"
        base_duration = duration_by_layout.get(layout, 3.2)
        scenes.append(
            _designed_scene(
                layout,
                frame_title,
                frame_subtitle,
                design=design,
                category=category,
                eyebrow=f"{index + 1:02d} / {'RESEARCH' if brief.get('online_facts') else 'SUBJECT NOTES'}",
                bullets=bullets,
                duration=base_duration * (0.88 + ((topic_seed >> (index + 1)) % 6) * 0.05),
                image=image,
                secondary=secondary,
                video=video,
                style=(seed + index + 1) % 5,
                variant=(composition + seed + (index + 1) * 3) % 12,
                type_scale=base_type_scale * (0.96 + ((index + seed) % 3) * 0.04),
                motion_variant=int(design.get("motion_variant") or 0),
            )
        )

    source_note = f"{len(sources)} منبع · {design.get('name')}" if sources else str(design.get("name") or "SIMORGH STUDIO")
    scenes.append(
        _designed_scene(
            "outro",
            title,
            source_note,
            design=design,
            category=category,
            eyebrow="RESEARCHED & DIRECTED BY SIMORGH" if sources else "DIRECTED BY SIMORGH",
            duration=(2.7, 3.2, 2.4, 3.6)[(composition + seed) % 4],
            style=(seed + len(scenes)) % 5,
            variant=(composition + seed + len(scenes) * 3) % 12,
            type_scale=base_type_scale,
            motion_variant=int(design.get("motion_variant") or 0),
        )
    )
    return scenes


def build_storyboard(
    prompt: str,
    *,
    aspect: str = "16:9",
    total_duration: float | None = None,
    headline: str | None = None,
    subtitle: str | None = None,
    subject: str | None = None,
    research: dict | None = None,
    seed: int = 0,
) -> list[dict]:
    lowered = prompt.lower()
    if research is not None:
        scenes = _research_storyboard(
            prompt,
            headline=headline,
            subject=subject,
            research=research,
            seed=seed,
        )
        if total_duration:
            total_duration = min(45.0, max(2.0, float(total_duration)))
            if total_duration <= 7 and len(scenes) > 3:
                scenes = [scenes[0], scenes[len(scenes) // 2], scenes[-1]]
            elif total_duration <= 12 and len(scenes) > 5:
                scenes = [*scenes[:4], scenes[-1]]
            current = sum(scene["duration"] for scene in scenes)
            scale = total_duration / current
            for scene in scenes:
                scene["duration"] = max(0.65, scene["duration"] * scale)
            actual = sum(scene["duration"] for scene in scenes)
            if actual > total_duration:
                correction = total_duration / actual
                for scene in scenes:
                    scene["duration"] *= correction
        return scenes
    capability_request = any(
        word in lowered for word in ("قابلیت", "خودت", "خودتو", "خودش", "خودشو", "آرتا", "سیمرغ", "arta", "simorgh")
    ) and any(word in lowered for word in ("معرفی", "قابلیت", "خودت", "خودتو", "خودش", "خودشو"))
    if capability_request:
        scenes = capabilities_storyboard()
        if headline:
            scenes[0]["title"] = clean_text(headline)[:80]
            scenes[-1]["title"] = clean_text(headline)[:80]
    elif headline or subject:
        brand = clean_text(subject or _topic_from_prompt(prompt))[:90] or "برند تو"
        title = clean_text(headline or brand)[:80]
        scenes = [
            _scene(
                "hero",
                title,
                brand,
                eyebrow="SIMORGH / BRAND FILM",
                icon="spark",
                palette="violet",
                duration=3.6,
            ),
            _scene(
                "feature",
                brand,
                "یک معرفی کوتاه، مدرن و به‌یادماندنی",
                eyebrow="01 / BRAND",
                icon="spark",
                palette="ocean",
                duration=3.2,
            ),
            _scene(
                "cards",
                "قصهٔ برند، در چند قاب",
                "",
                eyebrow="02 / STORY",
                bullets=[title, brand, "طراحی و حرکت"],
                icon="layers",
                palette="sunset",
                duration=3.6,
            ),
            _scene(
                "feature",
                "یک انتخاب متفاوت",
                "ساخته‌شده از روی دستور تو",
                eyebrow="03 / IDENTITY",
                icon="image",
                palette="gold",
                duration=3.0,
            ),
            _scene(
                "outro",
                title,
                brand,
                eyebrow="SIMORGH STUDIO",
                icon="logo",
                palette="violet",
                duration=3.2,
            ),
        ]
    else:
        topic = _topic_from_prompt(prompt)
        supplied = [part.strip() for part in re.split(r"\n+|\s*\|\|\s*", prompt) if part.strip()]
        if len(supplied) <= 1:
            supplied = [part.strip() for part in re.split(r"[।.!?؛;]", prompt) if len(part.strip()) > 8]
        content = supplied[:4]
        if not content:
            content = [topic]
        scenes = [
            _scene("hero", topic, "یک روایت کوتاه، ساخته‌شده از دستور تو", eyebrow="SIMORGH / AUTO-DIRECTED", icon="spark", palette="violet", duration=3.6),
        ]
        palettes = ["ocean", "sunset", "gold", "violet"]
        layouts = ["feature", "cards", "feature", "terminal"]
        for index, part in enumerate(content):
            title = clean_text(part)
            if len(title) > 62:
                title = title[:62].rstrip() + "…"
            scenes.append(
                _scene(
                    layouts[index % len(layouts)],
                    title,
                    "",
                    eyebrow=f"{index + 1:02d} / STORY",
                    bullets=[f"فصل {index + 1}", "حرکت و ریتم", "تایپوگرافی"],
                    icon=["spark", "layers", "image", "code"][index % 4],
                    palette=palettes[index % len(palettes)],
                    duration=3.2,
                )
            )
        scenes.append(
            _scene("outro", "ساخته‌شده با سیمرغ", "یک دستور دیگر هم بده", eyebrow="SIMORGH STUDIO", icon="logo", palette="violet", duration=3.0)
        )
    if total_duration:
        total_duration = min(45.0, max(8.0, float(total_duration)))
        current = sum(scene["duration"] for scene in scenes)
        scale = total_duration / current
        for scene in scenes:
            scene["duration"] = max(1.8, scene["duration"] * scale)
    return scenes


def draw_icon(draw: ImageDraw.ImageDraw, kind: str, box: tuple[int, int, int, int], color, width: int = 4) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cx, cy = x0 + w / 2, y0 + h / 2
    if kind == "play":
        draw.rounded_rectangle(box, radius=int(w * 0.2), outline=color, width=width)
        draw.polygon([(x0 + w * 0.40, y0 + h * 0.28), (x0 + w * 0.40, y0 + h * 0.72), (x0 + w * 0.72, y0 + h * 0.50)], fill=color)
    elif kind == "mic":
        draw.rounded_rectangle((cx - w * 0.15, y0 + h * 0.10, cx + w * 0.15, y0 + h * 0.60), radius=int(w * 0.15), outline=color, width=width)
        draw.arc((cx - w * 0.29, y0 + h * 0.28, cx + w * 0.29, y0 + h * 0.73), 0, 180, fill=color, width=width)
        draw.line((cx, y0 + h * 0.72, cx, y0 + h * 0.88), fill=color, width=width)
        draw.line((cx - w * 0.18, y0 + h * 0.88, cx + w * 0.18, y0 + h * 0.88), fill=color, width=width)
    elif kind == "wave":
        for index in range(7):
            heights = [0.24, 0.48, 0.72, 0.95, 0.66, 0.42, 0.22]
            x = x0 + w * (0.10 + index * 0.13)
            hh = h * heights[index]
            draw.line((x, cy - hh / 2, x, cy + hh / 2), fill=color, width=width + 1)
    elif kind == "image":
        draw.rounded_rectangle(box, radius=int(w * 0.10), outline=color, width=width)
        draw.ellipse((x0 + w * 0.17, y0 + h * 0.18, x0 + w * 0.35, y0 + h * 0.36), fill=color)
        draw.polygon([(x0 + w * 0.12, y0 + h * 0.80), (x0 + w * 0.40, y0 + h * 0.48), (x0 + w * 0.57, y0 + h * 0.68), (x0 + w * 0.72, y0 + h * 0.45), (x0 + w * 0.90, y0 + h * 0.80)], fill=color)
    elif kind == "code":
        draw.arc((x0 + w * 0.04, cy - h * 0.24, x0 + w * 0.45, cy + h * 0.24), 90, 270, fill=color, width=width)
        draw.arc((x1 - w * 0.45, cy - h * 0.24, x1 - w * 0.04, cy + h * 0.24), 270, 90, fill=color, width=width)
        draw.line((cx + w * 0.13, y0 + h * 0.16, cx - w * 0.13, y1 - h * 0.16), fill=color, width=width)
    elif kind == "layers":
        for index in range(3):
            inset = (0.10, 0.23, 0.36)[index]
            yy = y0 + h * (0.20 + index * 0.23)
            points = [(cx, yy), (x1 - w * inset, yy + h * 0.13), (cx, yy + h * 0.26), (x0 + w * inset, yy + h * 0.13), (cx, yy)]
            draw.line(points, fill=color, width=width)
    elif kind == "logo":
        draw.polygon([(cx, y0 + h * 0.08), (x1 - w * 0.12, y1 - h * 0.18), (cx, y1 - h * 0.35), (x0 + w * 0.12, y1 - h * 0.18)], outline=color)
        draw.line((cx, y0 + h * 0.08, cx, y1 - h * 0.35), fill=color, width=width)
        draw.line((x0 + w * 0.12, y1 - h * 0.18, x1 - w * 0.12, y1 - h * 0.18), fill=color, width=width)
    elif kind == "bird":
        # Stylized bird: body, wing, beak and tail.
        draw.ellipse((x0 + w * 0.22, y0 + h * 0.30, x0 + w * 0.72, y0 + h * 0.78), outline=color, width=width)
        draw.arc((x0 + w * 0.30, y0 + h * 0.40, x0 + w * 0.76, y0 + h * 0.90), 195, 335, fill=color, width=width)
        draw.polygon([(x0 + w * 0.70, y0 + h * 0.42), (x1 - w * 0.06, y0 + h * 0.52), (x0 + w * 0.70, y0 + h * 0.60)], fill=color)
        draw.line((x0 + w * 0.28, y0 + h * 0.65, x0 + w * 0.06, y0 + h * 0.82), fill=color, width=width)
        draw.line((x0 + w * 0.36, y0 + h * 0.72, x0 + w * 0.18, y1 - h * 0.06), fill=color, width=width)
        draw.ellipse((x0 + w * 0.58, y0 + h * 0.32, x0 + w * 0.67, y0 + h * 0.41), fill=color)
    elif kind == "leaf":
        draw.ellipse((x0 + w * 0.16, y0 + h * 0.10, x1 - w * 0.10, y1 - h * 0.22), outline=color, width=width)
        draw.line((x0 + w * 0.22, y1 - h * 0.12, x1 - w * 0.18, y0 + h * 0.20), fill=color, width=width)
    elif kind == "heart":
        draw.polygon([(cx, y1 - h * 0.12), (x0 + w * 0.10, cy), (x0 + w * 0.20, y0 + h * 0.18), (cx, y0 + h * 0.42), (x1 - w * 0.20, y0 + h * 0.18), (x1 - w * 0.10, cy)], outline=color)
        draw.line((cx, y0 + h * 0.42, cx, y1 - h * 0.12), fill=color, width=width)
    else:  # spark
        draw.polygon(
            [(cx, y0), (cx + w * 0.10, cy - h * 0.10), (x1, cy), (cx + w * 0.10, cy + h * 0.10), (cx, y1), (cx - w * 0.10, cy + h * 0.10), (x0, cy), (cx - w * 0.10, cy - h * 0.10)],
            fill=color,
        )


def _topic_category(text: str) -> str:
    lowered = (text or "").lower()
    groups = (
        ("bird", ("پرنده", "پرنده‌فروشی", "پرنده فروشی", "طوطی", "قناری", "مرغ", "bird", "parrot")),
        ("coffee", ("قهوه", "کافه", "coffee", "cafe", "espresso")),
        ("camera", ("عکاسی", "دوربین", "photograph", "camera", "فیلمبرداری")),
        ("desert", ("کویر", "بیابان", "desert", "سفر", "travel", "dune")),
        ("space", ("فضا", "سیاره", "کهکشان", "space", "planet", "galaxy", "star")),
        ("music", ("موسیقی", "آهنگ", "موزیک", "music", "song")),
        ("book", ("کتاب", "ادبیات", "book", "literature", "study")),
        ("tech", ("فناوری", "تکنولوژی", "هوش مصنوعی", "technology", "artificial intelligence", "arta", "آرتا", "simorgh", "سیمرغ")),
        ("nature", ("طبیعت", "گل", "گیاه", "nature", "flower", "garden")),
        ("bread", ("نان‌پزی", "نان پزی", "خمیرترش", "خمیر ترش", "sourdough", "bread baking")),
        ("food", ("غذا", "رستوران", "food", "restaurant", "آشپزی")),
        ("architecture", ("معماری", "ساختمان", "architecture", "building", "شهر")),
        ("surf", ("موج‌سواری", "موج سواری", "surf", "surfing", "hawaii", "هاوایی")),
        ("sport", ("ورزش", "فوتبال", "sport", "football", "fitness")),
        ("fashion", ("مد", "پوشاک", "fashion", "style")),
    )
    for category, words in groups:
        if any(word in lowered for word in words):
            return category
    return "abstract"


def draw_topic_art(
    draw: ImageDraw.ImageDraw,
    category: str,
    box: tuple[int, int, int, int],
    colors: tuple,
    progress: float = 1.0,
    seed: int = 0,
) -> None:
    """Draw a topic-specific animated illustration, not a generic icon."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w <= 4 or h <= 4:
        return
    dark, mid, accent, light = colors
    ink = (*light, 225)
    soft = (*light, 100)
    bright = (*accent, 180)
    faint = (*accent, 50)
    line = max(3, int(min(w, h) * 0.025))
    p = max(0.0, min(1.0, progress))
    shift = math.sin(p * math.pi)

    if category == "coffee":
        # Saucer, cup, handle and three animated steam ribbons.
        draw.ellipse((x0 + w * 0.12, y0 + h * 0.74, x1 - w * 0.10, y1 - h * 0.12), fill=faint, outline=soft, width=line)
        cup = (x0 + w * 0.23, y0 + h * (0.38 - 0.015 * shift), x0 + w * 0.74, y0 + h * 0.76)
        draw.rounded_rectangle(cup, radius=int(w * 0.09), fill=(*mid, 235), outline=ink, width=line)
        draw.ellipse((cup[0] + 8, cup[1] - h * 0.04, cup[2] - 8, cup[1] + h * 0.10), fill=dark, outline=ink, width=line)
        draw.arc((x0 + w * 0.68, y0 + h * 0.44, x1 - w * 0.04, y0 + h * 0.70), -70, 80, fill=ink, width=line + 2)
        for index in range(3):
            xx = x0 + w * (0.36 + index * 0.12)
            points = []
            for step in range(8):
                yy = y0 + h * (0.34 - step * 0.035)
                xxx = xx + math.sin(step * 0.9 + p * 4 + index) * w * 0.035
                points.append((xxx, yy))
            draw.line(points, fill=soft, width=max(2, line - 1))
        for index in range(7):
            bx = x0 + w * (0.10 + (index * 0.157) % 0.82)
            by = y0 + h * (0.12 + (index * 0.113) % 0.20)
            draw.ellipse((bx, by, bx + w * 0.055, by + h * 0.04), fill=bright)
            draw.arc((bx, by, bx + w * 0.055, by + h * 0.04), 80, 260, fill=dark, width=max(1, line // 3))

    elif category == "camera":
        body = (x0 + w * 0.10, y0 + h * 0.27, x1 - w * 0.10, y1 - h * 0.17)
        draw.rounded_rectangle(body, radius=int(w * 0.06), fill=(*mid, 225), outline=ink, width=line)
        draw.polygon([(x0 + w * 0.30, y0 + h * 0.27), (x0 + w * 0.39, y0 + h * 0.13), (x0 + w * 0.63, y0 + h * 0.13), (x0 + w * 0.72, y0 + h * 0.27)], fill=(*mid, 225), outline=ink)
        cx, cy = x0 + w * 0.54, y0 + h * 0.56
        for index, ratio in enumerate((0.31, 0.23, 0.14)):
            radius = min(w, h) * ratio
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*dark, 220) if index == 2 else None, outline=ink if index != 1 else bright, width=line)
        draw.ellipse((cx + w * 0.18, y0 + h * 0.34, cx + w * 0.24, y0 + h * 0.40), fill=ink)
        for index in range(6):
            angle = index * math.pi / 3 + p * 0.12
            px = cx + math.cos(angle) * w * 0.09
            py = cy + math.sin(angle) * w * 0.09
            draw.line((cx, cy, px, py), fill=soft, width=max(2, line // 2))
        draw.line((x0 + w * 0.16, y0 + h * 0.20, x0 + w * 0.29, y0 + h * 0.20), fill=ink, width=line)

    elif category == "desert":
        sun_r = min(w, h) * (0.13 + 0.01 * shift)
        sx, sy = x0 + w * 0.72, y0 + h * 0.23
        draw.ellipse((sx - sun_r, sy - sun_r, sx + sun_r, sy + sun_r), fill=bright)
        draw.polygon([(x0, y0 + h * 0.67), (x0 + w * 0.24, y0 + h * 0.43), (x0 + w * 0.47, y0 + h * 0.67), (x0 + w * 0.72, y0 + h * 0.40), (x1, y0 + h * 0.64), (x1, y1), (x0, y1)], fill=(*accent, 120))
        draw.polygon([(x0, y0 + h * 0.77), (x0 + w * 0.30, y0 + h * 0.57), (x0 + w * 0.58, y0 + h * 0.80), (x0 + w * 0.84, y0 + h * 0.63), (x1, y0 + h * 0.74), (x1, y1), (x0, y1)], fill=(*mid, 230))
        draw.line((x0 + w * 0.46, y1, x0 + w * (0.50 + 0.03 * shift), y0 + h * 0.62), fill=(*light, 150), width=line)
        tx, ty = x0 + w * 0.51, y0 + h * 0.58
        draw.ellipse((tx - 5, ty - h * 0.10, tx + 5, ty - h * 0.05), fill=ink)
        draw.line((tx, ty - h * 0.04, tx, ty + h * 0.08, tx - w * 0.05, ty + h * 0.20), fill=ink, width=line)
        draw.line((tx, ty + h * 0.02, tx + w * 0.07, ty + h * 0.08), fill=ink, width=line)

    elif category == "bird":
        cx, cy = x0 + w * 0.50, y0 + h * 0.53
        draw.ellipse((cx - w * 0.29, cy - h * 0.22, cx + w * 0.17, cy + h * 0.25), fill=(*mid, 220), outline=ink, width=line)
        draw.ellipse((cx - w * 0.02, cy - h * 0.36, cx + w * 0.31, cy - h * 0.02), fill=(*accent, 170), outline=ink, width=line)
        draw.polygon([(cx + w * 0.28, cy - h * 0.22), (x1 - w * 0.03, cy - h * 0.11), (cx + w * 0.28, cy - h * 0.02)], fill=ink)
        draw.ellipse((cx + w * 0.17, cy - h * 0.25, cx + w * 0.22, cy - h * 0.20), fill=dark)
        wing = [(cx - w * 0.19, cy - h * 0.05), (cx - w * 0.42, cy + h * (0.10 + 0.04 * shift)), (cx - w * 0.10, cy + h * 0.22), (cx + w * 0.11, cy + h * 0.08)]
        draw.polygon(wing, fill=bright, outline=ink)
        draw.polygon([(cx - w * 0.25, cy + h * 0.08), (x0 + w * 0.04, cy + h * 0.28), (cx - w * 0.04, cy + h * 0.20)], fill=ink)
        draw.line((cx - w * 0.01, cy + h * 0.23, cx - w * 0.03, cy + h * 0.36), fill=ink, width=line)
        draw.line((cx + w * 0.12, cy + h * 0.23, cx + w * 0.15, cy + h * 0.36), fill=ink, width=line)
        draw.arc((x0 + w * 0.06, y0 + h * 0.66, x1 - w * 0.05, y1 - h * 0.02), 195, 345, fill=soft, width=line)
        draw.line((x0 + w * 0.12, y0 + h * 0.80, x1 - w * 0.12, y0 + h * 0.72), fill=soft, width=line)

    elif category == "space":
        for index in range(34):
            xx = x0 + ((index * 83 + seed * 7) % 100) / 100 * w
            yy = y0 + ((index * 47 + seed * 3) % 100) / 100 * h
            radius = 1 + index % 3
            draw.ellipse((xx, yy, xx + radius, yy + radius), fill=(*light, 120 + index % 100))
        cx, cy = x0 + w * 0.53, y0 + h * 0.52
        radius = min(w, h) * 0.25
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*accent, 190), outline=ink, width=line)
        draw.arc((cx - radius * 1.65, cy - radius * 0.50, cx + radius * 1.65, cy + radius * 0.50), 185, 355, fill=ink, width=line + 2)
        draw.arc((cx - radius * 1.65, cy - radius * 0.50, cx + radius * 1.65, cy + radius * 0.50), 5, 175, fill=bright, width=line)
        rx, ry = x0 + w * 0.18, y0 + h * 0.26
        draw.polygon([(rx, ry - h * 0.12), (rx + w * 0.08, ry), (rx + w * 0.08, ry + h * 0.12), (rx, ry + h * 0.07)], fill=ink)
        draw.polygon([(rx, ry + h * 0.08), (rx - w * 0.04, ry + h * (0.18 + 0.03 * shift)), (rx + w * 0.06, ry + h * 0.11)], fill=bright)

    elif category == "music":
        for index in range(13):
            heights = [0.18, 0.33, 0.62, 0.88, 0.48, 0.70, 0.36, 0.82, 0.55, 0.94, 0.44, 0.68, 0.25]
            xx = x0 + w * (0.06 + index * 0.073)
            hh = h * heights[index] * (0.90 + 0.10 * math.sin(p * 5 + index))
            draw.line((xx, y0 + h * 0.52 - hh / 2, xx, y0 + h * 0.52 + hh / 2), fill=ink if index % 3 == 0 else bright, width=max(3, line))
        draw.ellipse((x0 + w * 0.18, y0 + h * 0.67, x0 + w * 0.34, y0 + h * 0.82), fill=ink)
        draw.line((x0 + w * 0.32, y0 + h * 0.72, x0 + w * 0.32, y0 + h * 0.18), fill=ink, width=line)
        draw.arc((x0 + w * 0.32, y0 + h * 0.16, x0 + w * 0.55, y0 + h * 0.38), 180, 350, fill=ink, width=line)

    elif category == "book":
        draw.polygon([(x0 + w * 0.08, y0 + h * 0.27), (x0 + w * 0.46, y0 + h * 0.37), (x0 + w * 0.46, y1 - h * 0.10), (x0 + w * 0.08, y1 - h * 0.22)], fill=(*mid, 230), outline=ink)
        draw.polygon([(x1 - w * 0.08, y0 + h * 0.27), (x0 + w * 0.54, y0 + h * 0.37), (x0 + w * 0.54, y1 - h * 0.10), (x1 - w * 0.08, y1 - h * 0.22)], fill=(*mid, 230), outline=ink)
        draw.line((x0 + w * 0.50, y0 + h * 0.37, x0 + w * 0.50, y1 - h * 0.10), fill=ink, width=line)
        for index in range(5):
            yy = y0 + h * (0.47 + index * 0.065)
            draw.line((x0 + w * 0.15, yy, x0 + w * 0.40, yy + h * 0.035), fill=soft, width=max(2, line // 2))
            draw.line((x0 + w * 0.60, yy + h * 0.035, x1 - w * 0.15, yy), fill=soft, width=max(2, line // 2))
        draw.polygon([(x0 + w * 0.62, y0 + h * 0.16), (x0 + w * 0.66, y0 + h * 0.26), (x0 + w * 0.77, y0 + h * 0.27), (x0 + w * 0.68, y0 + h * 0.34), (x0 + w * 0.69, y0 + h * 0.46), (x0 + w * 0.59, y0 + h * 0.38), (x0 + w * 0.48, y0 + h * 0.41), (x0 + w * 0.55, y0 + h * 0.30), (x0 + w * 0.50, y0 + h * 0.19), (x0 + w * 0.61, y0 + h * 0.25)], fill=bright)

    elif category == "deep_sea":
        # Bioluminescent jelly and an anglerfish silhouette; no shallow-water
        # coral is substituted for a deep-sea subject.
        for index in range(28):
            xx = x0 + ((index * 71 + seed * 5) % 100) / 100 * w
            yy = y0 + ((index * 43 + seed * 11) % 100) / 100 * h
            radius = max(1, int(min(w, h) * (0.004 + (index % 3) * 0.002)))
            glow = (*light, 70 + index % 100)
            draw.ellipse((xx - radius * 2, yy - radius * 2, xx + radius * 2, yy + radius * 2), fill=(*accent, 25))
            draw.ellipse((xx - radius, yy - radius, xx + radius, yy + radius), fill=glow)
        jx, jy = x0 + w * 0.35, y0 + h * (0.36 + 0.012 * shift)
        jr = min(w, h) * 0.17
        draw.pieslice((jx - jr, jy - jr, jx + jr, jy + jr), 180, 360, fill=(*accent, 145), outline=ink, width=line)
        draw.arc((jx - jr, jy - jr, jx + jr, jy + jr), 180, 360, fill=bright, width=line + 1)
        for index in range(7):
            xx = jx - jr * 0.78 + index * jr * 0.26
            points = []
            for step in range(8):
                yy = jy + step * h * 0.055
                xxx = xx + math.sin(step * 0.85 + p * 4 + index * 0.6) * w * 0.018
                points.append((xxx, yy))
            draw.line(points, fill=soft if index % 2 else bright, width=max(2, line // 2))
        fx, fy = x0 + w * 0.72, y0 + h * 0.65
        body_r = min(w, h) * 0.15
        draw.ellipse((fx - body_r, fy - body_r * 0.66, fx + body_r, fy + body_r * 0.66), fill=(*mid, 230), outline=ink, width=line)
        draw.polygon([(fx - body_r * 0.82, fy), (fx - body_r * 1.55, fy - body_r * 0.72), (fx - body_r * 1.42, fy + body_r * 0.74)], fill=(*mid, 230), outline=ink)
        draw.ellipse((fx + body_r * 0.40, fy - body_r * 0.26, fx + body_r * 0.56, fy - body_r * 0.06), fill=light)
        draw.arc((fx + body_r * 0.30, fy + body_r * 0.05, fx + body_r * 0.90, fy + body_r * 0.48), 10, 160, fill=ink, width=max(2, line // 2))
        for index in range(3):
            draw.polygon(
                [(fx + body_r * (0.42 + index * 0.13), fy - body_r * 0.60),
                 (fx + body_r * (0.50 + index * 0.13), fy - body_r * 0.85),
                 (fx + body_r * (0.58 + index * 0.13), fy - body_r * 0.58)],
                fill=ink,
            )
        lure_x, lure_y = fx + body_r * 0.62, fy - body_r * (0.96 + 0.06 * shift)
        draw.line((fx + body_r * 0.42, fy - body_r * 0.52, lure_x, lure_y), fill=soft, width=max(2, line // 2))
        draw.ellipse((lure_x - body_r * 0.13, lure_y - body_r * 0.13, lure_x + body_r * 0.13, lure_y + body_r * 0.13), fill=bright)

    elif category == "app":
        # Phone UI / navigation: a recognizable how-to illustration with an
        # Explore destination, not an unrelated stock photo or generic chip.
        phone = (x0 + w * 0.28, y0 + h * 0.06, x1 - w * 0.28, y1 - h * 0.05)
        draw.rounded_rectangle(phone, radius=int(w * 0.08), fill=(*mid, 245), outline=ink, width=line + 1)
        screen = (phone[0] + w * 0.035, phone[1] + h * 0.09, phone[2] - w * 0.035, phone[3] - h * 0.10)
        draw.rounded_rectangle(screen, radius=int(w * 0.035), fill=(*dark, 245), outline=soft, width=max(2, line // 2))
        draw.ellipse((x0 + w * 0.47, y0 + h * 0.10, x0 + w * 0.53, y0 + h * 0.125), fill=ink)
        sw, sh = screen[2] - screen[0], screen[3] - screen[1]
        draw.text((screen[0] + sw * 0.08, screen[1] + sh * 0.07), "Home", fill=soft)
        # Search field and content cards.
        draw.rounded_rectangle(
            (screen[0] + sw * 0.08, screen[1] + sh * 0.18, screen[2] - sw * 0.08, screen[1] + sh * 0.29),
            radius=int(sw * 0.04), fill=faint, outline=soft, width=max(1, line // 3),
        )
        for index in range(3):
            yy = screen[1] + sh * (0.35 + index * 0.16)
            draw.rounded_rectangle(
                (screen[0] + sw * 0.08, yy, screen[2] - sw * 0.08, yy + sh * 0.11),
                radius=int(sw * 0.025), fill=faint, outline=soft, width=max(1, line // 3),
            )
        # Bottom navigation with Explore highlighted.
        nav_y = screen[3] - sh * 0.13
        draw.line((screen[0], nav_y, screen[2], nav_y), fill=soft, width=max(1, line // 3))
        for index in range(4):
            cx = screen[0] + sw * (0.14 + index * 0.24)
            active = index == 1
            if active:
                draw.rounded_rectangle(
                    (cx - sw * 0.10, nav_y + sh * 0.015, cx + sw * 0.10, screen[3] - sh * 0.015),
                    radius=int(sw * 0.035), fill=bright,
                )
            draw.ellipse((cx - sw * 0.018, nav_y + sh * 0.035, cx + sw * 0.018, nav_y + sh * 0.071), fill=ink if active else soft)
            if active:
                draw.text((cx - sw * 0.055, nav_y + sh * 0.074), "Explore", fill=ink)
        # Finger tap indicator above the active destination.
        tap_x = screen[0] + sw * 0.38
        tap_y = nav_y - sh * (0.02 + 0.015 * shift)
        draw.ellipse((tap_x - sw * 0.055, tap_y - sw * 0.055, tap_x + sw * 0.055, tap_y + sw * 0.055), outline=bright, width=line)
        draw.line((tap_x, tap_y, tap_x + sw * 0.08, tap_y - sh * 0.08), fill=ink, width=line)

    elif category in {"tech", "abstract"}:
        if category == "tech":
            chip = (x0 + w * 0.25, y0 + h * 0.23, x1 - w * 0.25, y1 - h * 0.23)
            draw.rounded_rectangle(chip, radius=int(w * 0.05), fill=(*mid, 210), outline=ink, width=line)
            inner = (x0 + w * 0.36, y0 + h * 0.35, x1 - w * 0.36, y1 - h * 0.35)
            draw.rounded_rectangle(inner, radius=int(w * 0.025), outline=bright, width=line)
            for index in range(5):
                yy = y0 + h * (0.29 + index * 0.10)
                draw.line((x0 + w * 0.09, yy, x0 + w * 0.25, yy), fill=ink, width=max(2, line - 1))
                draw.line((x1 - w * 0.25, yy, x1 - w * 0.09, yy), fill=ink, width=max(2, line - 1))
            for index in range(5):
                xx = x0 + w * (0.33 + index * 0.09)
                draw.line((xx, y0 + h * 0.08, xx, y0 + h * 0.23), fill=ink, width=max(2, line - 1))
                draw.line((xx, y1 - h * 0.23, xx, y1 - h * 0.08), fill=ink, width=max(2, line - 1))
            draw.polygon([(x0 + w * 0.48, y0 + h * 0.39), (x0 + w * 0.53, y0 + h * 0.49), (x0 + w * 0.64, y0 + h * 0.50), (x0 + w * 0.55, y0 + h * 0.58), (x0 + w * 0.56, y0 + h * 0.70), (x0 + w * 0.47, y0 + h * 0.62), (x0 + w * 0.36, y0 + h * 0.65), (x0 + w * 0.43, y0 + h * 0.54)], fill=bright)
        else:
            variant = seed % 4
            if variant == 0:
                for index in range(5):
                    inset = index * min(w, h) * 0.075
                    draw.arc((x0 + inset, y0 + inset * 0.4, x1 - inset, y1 - inset * 0.4), 200 + index * 8, 510 - index * 9, fill=ink if index == 0 else bright, width=line)
                draw.ellipse((x0 + w * 0.40, y0 + h * 0.36, x0 + w * 0.62, y0 + h * 0.60), fill=bright)
            elif variant == 1:
                for index in range(7):
                    xx = x0 + w * (0.07 + index * 0.14)
                    hh = h * (0.20 + 0.55 * abs(math.sin(index * 1.3 + seed)))
                    draw.rounded_rectangle((xx, y0 + h * 0.78 - hh, xx + w * 0.09, y0 + h * 0.78), radius=int(w * 0.02), fill=bright if index % 2 else faint, outline=ink, width=max(2, line // 2))
            elif variant == 2:
                points = []
                for index in range(16):
                    angle = -math.pi / 2 + index * math.pi / 8
                    radius = min(w, h) * (0.30 if index % 2 == 0 else 0.14)
                    points.append((x0 + w * 0.50 + math.cos(angle) * radius, y0 + h * 0.52 + math.sin(angle) * radius))
                draw.polygon(points, fill=faint, outline=ink)
                draw.ellipse((x0 + w * 0.39, y0 + h * 0.40, x0 + w * 0.61, y0 + h * 0.62), fill=bright)
            else:
                for index in range(6):
                    offset = index * w * 0.09 + (p * w * 0.03)
                    draw.arc((x0 + offset, y0 + h * 0.12, x0 + w * 0.52 + offset, y1 - h * 0.12), 100, 270, fill=bright if index % 2 else ink, width=line)

    elif category == "nature":
        for index in range(7):
            angle = index * math.tau / 7 + p * 0.08
            cx, cy = x0 + w * 0.50, y0 + h * 0.48
            px = cx + math.cos(angle) * w * 0.19
            py = cy + math.sin(angle) * h * 0.22
            draw.ellipse((px - w * 0.12, py - h * 0.17, px + w * 0.12, py + h * 0.17), fill=bright, outline=ink, width=max(2, line // 2))
        draw.ellipse((x0 + w * 0.41, y0 + h * 0.37, x0 + w * 0.59, y0 + h * 0.57), fill=ink)
        draw.line((x0 + w * 0.50, y0 + h * 0.57, x0 + w * 0.50, y1 - h * 0.08), fill=ink, width=line)
        draw.ellipse((x0 + w * 0.22, y0 + h * 0.65, x0 + w * 0.48, y0 + h * 0.82), fill=faint, outline=soft, width=max(2, line // 2))
        draw.ellipse((x0 + w * 0.53, y0 + h * 0.72, x0 + w * 0.80, y0 + h * 0.88), fill=faint, outline=soft, width=max(2, line // 2))

    elif category == "food":
        draw.ellipse((x0 + w * 0.12, y0 + h * 0.28, x1 - w * 0.12, y1 - h * 0.10), fill=faint, outline=ink, width=line)
        draw.ellipse((x0 + w * 0.22, y0 + h * 0.37, x1 - w * 0.22, y1 - h * 0.24), fill=(*mid, 220))
        for index in range(6):
            xx = x0 + w * (0.30 + (index * 0.097) % 0.40)
            yy = y0 + h * (0.44 + (index * 0.061) % 0.22)
            draw.ellipse((xx, yy, xx + w * 0.08, yy + h * 0.06), fill=bright)
        draw.line((x0 + w * 0.10, y0 + h * 0.17, x0 + w * 0.06, y1 - h * 0.14), fill=ink, width=line)
        draw.line((x1 - w * 0.10, y0 + h * 0.17, x1 - w * 0.06, y1 - h * 0.14), fill=ink, width=line)

    elif category == "architecture":
        draw.polygon([(x0 + w * 0.18, y0 + h * 0.35), (x0 + w * 0.50, y0 + h * 0.10), (x1 - w * 0.18, y0 + h * 0.35)], fill=faint, outline=ink)
        draw.rectangle((x0 + w * 0.20, y0 + h * 0.35, x1 - w * 0.20, y1 - h * 0.12), fill=(*mid, 220), outline=ink, width=line)
        for index in range(5):
            xx = x0 + w * (0.27 + index * 0.12)
            draw.rectangle((xx, y0 + h * 0.43, xx + w * 0.06, y1 - h * 0.12), fill=bright)
        draw.line((x0 + w * 0.11, y1 - h * 0.12, x1 - w * 0.11, y1 - h * 0.12), fill=ink, width=line)

    elif category == "sport":
        cx, cy = x0 + w * 0.50, y0 + h * 0.50
        radius = min(w, h) * 0.30
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=faint, outline=ink, width=line)
        draw.polygon([(cx, cy - radius * 0.40), (cx + radius * 0.38, cy - radius * 0.12), (cx + radius * 0.24, cy + radius * 0.33), (cx - radius * 0.24, cy + radius * 0.33), (cx - radius * 0.38, cy - radius * 0.12)], fill=bright, outline=ink)
        for index in range(5):
            angle = -math.pi / 2 + index * math.tau / 5
            px = cx + math.cos(angle) * radius * 0.76
            py = cy + math.sin(angle) * radius * 0.76
            draw.line((cx, cy, px, py), fill=soft, width=max(2, line // 2))

    elif category == "fashion":
        draw.polygon([(x0 + w * 0.35, y0 + h * 0.12), (x0 + w * 0.65, y0 + h * 0.12), (x0 + w * 0.74, y0 + h * 0.40), (x1 - w * 0.16, y1 - h * 0.10), (x0 + w * 0.16, y1 - h * 0.10), (x0 + w * 0.26, y0 + h * 0.40)], fill=faint, outline=ink)
        draw.line((x0 + w * 0.35, y0 + h * 0.12, x0 + w * 0.50, y0 + h * 0.38, x0 + w * 0.65, y0 + h * 0.12), fill=ink, width=line)
        for index in range(4):
            yy = y0 + h * (0.49 + index * 0.09)
            draw.arc((x0 + w * 0.22, yy, x1 - w * 0.22, yy + h * 0.20), 0, 180, fill=soft, width=max(2, line // 2))

    elif category == "health":
        # Pulse line, heart and a calm circular breathing rhythm.
        cx, cy = x0 + w * 0.50, y0 + h * 0.48
        for index in range(3):
            radius = min(w, h) * (0.27 + index * 0.09 + 0.01 * shift)
            draw.arc((cx - radius, cy - radius, cx + radius, cy + radius), 20 + index * 16, 320 - index * 12, fill=soft, width=max(2, line // 2))
        heart = [(cx, cy + h * 0.24), (x0 + w * 0.22, cy), (x0 + w * 0.28, y0 + h * 0.20), (cx, y0 + h * 0.35), (x1 - w * 0.25, y0 + h * 0.20), (x1 - w * 0.19, cy)]
        draw.polygon(heart, fill=faint, outline=ink)
        pulse = [(x0 + w * 0.08, cy + h * 0.12), (x0 + w * 0.28, cy + h * 0.12), (x0 + w * 0.37, cy - h * 0.03), (x0 + w * 0.46, cy + h * 0.22), (x0 + w * 0.57, cy - h * 0.12), (x0 + w * 0.66, cy + h * 0.12), (x1 - w * 0.07, cy + h * 0.12)]
        draw.line(pulse, fill=bright, width=line + 1, joint="curve")
        draw.line((x0 + w * 0.20, y1 - h * 0.14, x1 - w * 0.18, y1 - h * 0.14), fill=ink, width=line)
        for index in range(5):
            xx = x0 + w * (0.26 + index * 0.12)
            draw.line((xx, y1 - h * 0.14, xx, y1 - h * 0.08), fill=soft, width=max(2, line // 2))

    elif category == "business":
        # Strategy map: rising bars, connected nodes and one clear direction.
        base_y = y1 - h * 0.16
        draw.line((x0 + w * 0.10, base_y, x1 - w * 0.08, base_y), fill=ink, width=line)
        points = []
        for index, level in enumerate((0.26, 0.39, 0.34, 0.58, 0.76)):
            xx = x0 + w * (0.16 + index * 0.16)
            yy = base_y - h * level
            bar_w = w * 0.085
            draw.rounded_rectangle((xx - bar_w / 2, yy, xx + bar_w / 2, base_y), radius=max(2, int(w * 0.01)), fill=faint, outline=ink, width=max(2, line // 2))
            points.append((xx, yy - h * 0.06))
        draw.line(points, fill=bright, width=line + 1, joint="curve")
        for px, py in points:
            draw.ellipse((px - w * 0.025, py - w * 0.025, px + w * 0.025, py + w * 0.025), fill=ink)
        draw.polygon([(x1 - w * 0.13, y0 + h * 0.13), (x1 - w * 0.06, y0 + h * 0.20), (x1 - w * 0.13, y0 + h * 0.27)], fill=ink)
        draw.line((x0 + w * 0.78, y0 + h * 0.20, x1 - w * 0.08, y0 + h * 0.20), fill=ink, width=line)

    elif category == "history":
        # Achaemenid-inspired columns, sun disk and an archival timeline.
        draw.ellipse((x0 + w * 0.68, y0 + h * 0.12, x0 + w * 0.86, y0 + h * 0.36), fill=bright)
        for index in range(6):
            xx = x0 + w * (0.15 + index * 0.13)
            draw.line((xx, y0 + h * 0.34, xx, y1 - h * 0.24), fill=ink, width=line)
            draw.line((xx - w * 0.025, y0 + h * 0.38, xx + w * 0.025, y0 + h * 0.38), fill=soft, width=max(2, line // 2))
        draw.polygon([(x0 + w * 0.08, y0 + h * 0.32), (x0 + w * 0.50, y0 + h * 0.10), (x1 - w * 0.10, y0 + h * 0.32)], fill=faint, outline=ink)
        draw.rectangle((x0 + w * 0.10, y1 - h * 0.24, x1 - w * 0.08, y1 - h * 0.16), fill=(*mid, 230), outline=ink, width=max(2, line // 2))
        draw.line((x0 + w * 0.16, y1 - h * 0.09, x1 - w * 0.12, y1 - h * 0.09), fill=ink, width=max(2, line // 2))
        for index in range(5):
            xx = x0 + w * (0.20 + index * 0.14)
            draw.ellipse((xx - w * 0.012, y1 - h * 0.105, xx + w * 0.012, y1 - h * 0.075), fill=bright)

    elif category == "animals":
        # Wildlife silhouette with alert ears, tail and a ground trail.
        body = (x0 + w * 0.24, y0 + h * 0.39, x1 - w * 0.20, y1 - h * 0.24)
        draw.ellipse(body, fill=(*mid, 225), outline=ink, width=line)
        head = (x0 + w * 0.57, y0 + h * 0.20, x1 - w * 0.10, y0 + h * 0.53)
        draw.ellipse(head, fill=faint, outline=ink, width=line)
        draw.polygon([(x0 + w * 0.63, y0 + h * 0.25), (x0 + w * 0.60, y0 + h * 0.06), (x0 + w * 0.73, y0 + h * 0.20)], fill=ink)
        draw.polygon([(x0 + w * 0.78, y0 + h * 0.21), (x0 + w * 0.88, y0 + h * 0.07), (x0 + w * 0.87, y0 + h * 0.29)], fill=ink)
        draw.ellipse((x0 + w * 0.76, y0 + h * 0.31, x0 + w * 0.81, y0 + h * 0.36), fill=dark)
        draw.polygon([(x1 - w * 0.17, y0 + h * 0.40), (x1 - w * 0.03, y0 + h * 0.28), (x1 - w * 0.08, y0 + h * 0.53)], fill=bright)
        for index, xx in enumerate((0.29, 0.42, 0.60, 0.72)):
            draw.line((x0 + w * xx, y1 - h * 0.26, x0 + w * (xx - 0.03), y1 - h * 0.08), fill=ink, width=line)
        draw.arc((x0 + w * 0.06, y0 + h * 0.66, x1 - w * 0.03, y1 - h * 0.01), 195, 345, fill=soft, width=max(2, line // 2))
        for index in range(5):
            xx = x0 + w * (0.10 + index * 0.18)
            draw.ellipse((xx, y1 - h * 0.10, xx + w * 0.035, y1 - h * 0.06), fill=bright)

    elif category == "automotive":
        # Electric vehicle side profile, charge line and road motion.
        body = [(x0 + w * 0.09, y0 + h * 0.60), (x0 + w * 0.21, y0 + h * 0.40), (x0 + w * 0.42, y0 + h * 0.34), (x0 + w * 0.67, y0 + h * 0.40), (x0 + w * 0.83, y0 + h * 0.54), (x1 - w * 0.06, y0 + h * 0.61), (x1 - w * 0.10, y1 - h * 0.24), (x0 + w * 0.14, y1 - h * 0.24)]
        draw.polygon(body, fill=(*mid, 235), outline=ink)
        draw.polygon([(x0 + w * 0.29, y0 + h * 0.42), (x0 + w * 0.45, y0 + h * 0.38), (x0 + w * 0.45, y0 + h * 0.51), (x0 + w * 0.20, y0 + h * 0.54)], fill=faint, outline=ink)
        draw.polygon([(x0 + w * 0.49, y0 + h * 0.38), (x0 + w * 0.63, y0 + h * 0.42), (x0 + w * 0.73, y0 + h * 0.52), (x0 + w * 0.49, y0 + h * 0.51)], fill=faint, outline=ink)
        for xx in (0.28, 0.74):
            cx = x0 + w * xx
            cy = y1 - h * 0.24
            radius = min(w, h) * 0.12
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=dark, outline=ink, width=line)
            draw.ellipse((cx - radius * 0.42, cy - radius * 0.42, cx + radius * 0.42, cy + radius * 0.42), fill=bright)
        bolt = [(x0 + w * 0.52, y0 + h * 0.12), (x0 + w * 0.40, y0 + h * 0.31), (x0 + w * 0.51, y0 + h * 0.31), (x0 + w * 0.45, y0 + h * 0.48), (x0 + w * 0.64, y0 + h * 0.25), (x0 + w * 0.53, y0 + h * 0.25)]
        draw.polygon(bolt, fill=bright, outline=ink)
        for index in range(4):
            yy = y0 + h * (0.67 + index * 0.06)
            draw.line((x0 + w * 0.04, yy, x0 + w * 0.14, yy), fill=soft, width=max(2, line // 2))
        draw.line((x0 + w * 0.04, y1 - h * 0.10, x1 - w * 0.03, y1 - h * 0.10), fill=ink, width=line)

    elif category == "science":
        # Flask, molecules and measured reaction bubbles.
        flask = [(x0 + w * 0.40, y0 + h * 0.13), (x0 + w * 0.60, y0 + h * 0.13), (x0 + w * 0.60, y0 + h * 0.37), (x0 + w * 0.80, y1 - h * 0.14), (x0 + w * 0.20, y1 - h * 0.14), (x0 + w * 0.40, y0 + h * 0.37)]
        draw.polygon(flask, fill=faint, outline=ink)
        draw.line((x0 + w * 0.31, y0 + h * 0.66, x0 + w * 0.69, y0 + h * 0.66), fill=bright, width=line)
        draw.line((x0 + w * 0.34, y0 + h * 0.13, x0 + w * 0.66, y0 + h * 0.13), fill=ink, width=line)
        for index in range(6):
            bx = x0 + w * (0.34 + (index * 0.073) % 0.32)
            by = y0 + h * (0.74 - (index * 0.051) % 0.20) - shift * h * 0.03
            radius = min(w, h) * (0.018 + index % 3 * 0.007)
            draw.ellipse((bx - radius, by - radius, bx + radius, by + radius), outline=ink, width=max(2, line // 2))
        nodes = [(0.15, 0.24), (0.30, 0.18), (0.18, 0.43), (0.82, 0.26), (0.72, 0.17)]
        for index, (nx, ny) in enumerate(nodes):
            px, py = x0 + w * nx, y0 + h * ny
            if index:
                qx, qy = x0 + w * nodes[index - 1][0], y0 + h * nodes[index - 1][1]
                draw.line((px, py, qx, qy), fill=soft, width=max(2, line // 2))
            radius = min(w, h) * (0.035 + index % 2 * 0.012)
            draw.ellipse((px - radius, py - radius, px + radius, py + radius), fill=bright, outline=ink, width=max(2, line // 2))

    else:
        draw.ellipse((x0 + w * 0.16, y0 + h * 0.15, x1 - w * 0.16, y1 - h * 0.15), fill=faint, outline=ink, width=line)
        draw.polygon([(x0 + w * 0.50, y0 + h * 0.20), (x1 - w * 0.20, y1 - h * 0.20), (x0 + w * 0.20, y1 - h * 0.20)], fill=bright, outline=ink)


def _scene_colors(scene: dict) -> tuple:
    custom = scene.get("colors")
    if isinstance(custom, (list, tuple)) and len(custom) == 4:
        return tuple(tuple(int(channel) for channel in color[:3]) for color in custom)
    return PALETTES.get(scene.get("palette"), PALETTES["violet"])


@lru_cache(maxsize=16)
def _colors_from_photo(path: str) -> tuple | None:
    """Derive a dark editorial palette from a research image."""
    try:
        source = Image.open(path).convert("RGB").resize((90, 90))
        quantized = source.quantize(colors=5, method=Image.Quantize.MEDIANCUT)
        palette = quantized.getpalette() or []
        counts = sorted(quantized.getcolors() or [], reverse=True)
        chosen = None
        for _, index in counts:
            rgb = tuple(palette[index * 3:index * 3 + 3])
            if max(rgb) - min(rgb) > 18:
                chosen = rgb
                break
        if chosen is None and counts:
            chosen = tuple(palette[counts[0][1] * 3:counts[0][1] * 3 + 3])
        if not chosen:
            return None
        import colorsys

        h, s, v = colorsys.rgb_to_hsv(*(channel / 255 for channel in chosen))
        s = max(0.35, min(0.82, s))
        variants = []
        for hue_shift, sat, val in ((0.0, s * 0.72, 0.075), (0.02, s, 0.25), (-0.015, min(1.0, s * 1.1), 0.65), (0.035, s * 0.50, 0.94)):
            rgb = colorsys.hsv_to_rgb((h + hue_shift) % 1.0, min(1.0, sat), val)
            variants.append(tuple(int(channel * 255) for channel in rgb))
        return tuple(variants)
    except Exception:
        return None


def _base_scene(scene: dict, width: int, height: int, seconds: float) -> Image.Image:
    colors = _scene_colors(scene)
    image = _background(width, height, colors)
    draw = ImageDraw.Draw(image, "RGBA")
    accent, light = colors[2], colors[3]
    style = int(scene.get("style") or 0) % 5
    if style == 1:
        for index in range(-4, 12):
            offset = int((index * width * 0.15 + seconds * 18) % (width * 1.5)) - width // 2
            draw.line((offset, 0, offset + width // 2, height), fill=(*light, 22), width=max(2, width // 150))
        draw.ellipse(
            (int(width * 0.62), int(height * 0.10), int(width * 1.02), int(height * 0.70)),
            outline=(*accent, 80),
            width=max(2, width // 220),
        )
        return image
    if style == 2:
        cx, cy = int(width * 0.76), int(height * 0.34)
        for index in range(6):
            radius = int(min(width, height) * (0.10 + index * 0.075 + 0.01 * math.sin(seconds + index)))
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(*light, 38 + index * 7), width=2)
        for index in range(14):
            x = int((index * 97 + seconds * 9) % width)
            y = int((index * 61) % height)
            draw.rectangle((x, y, x + 3, y + 3), fill=(*light, 70))
        return image
    if style == 3:
        for index in range(13):
            x = int(width * (index / 12))
            amplitude = int(height * (0.08 + (index % 3) * 0.025))
            points = []
            for step in range(9):
                yy = int(height * step / 8)
                xx = x + int(math.sin(step * 0.9 + seconds * 0.8 + index) * amplitude)
                points.append((xx, yy))
            draw.line(points, fill=(*light, 34), width=max(2, width // 320))
        return image
    if style == 4:
        for row in range(9):
            for col in range(15):
                x = int(width * (0.06 + col * 0.065))
                y = int(height * (0.08 + row * 0.105))
                radius = 1 + ((row + col) % 3 == 0)
                draw.ellipse((x, y, x + radius, y + radius), fill=(*light, 58))
        draw.line((int(width * 0.08), int(height * 0.78), int(width * 0.92), int(height * 0.78)), fill=(*accent, 110), width=2)
        return image
    for index in range(3):
        phase = seconds * (0.45 + index * 0.12) + index * 2.1
        cx = int(width * (0.20 + index * 0.30 + 0.05 * math.sin(phase)))
        cy = int(height * (0.22 + 0.18 * math.cos(phase * 0.9)))
        radius = int(min(width, height) * (0.24 + index * 0.04))
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(*accent, 15 + index * 3))
    horizon = int(height * 0.68)
    for index in range(10):
        y = horizon + int((index * 61 + seconds * 20) % max(1, int(height * 0.35)))
        if y < height:
            draw.line((0, y, width, y), fill=(255, 255, 255, 12), width=1)
    for index in range(-6, 8):
        draw.line((width // 2, horizon, width // 2 + index * int(width * 0.15), height), fill=(255, 255, 255, 10), width=1)
    for index in range(22):
        x = (index * 101 + 29) % width
        y = int((index * 137 + 31 - seconds * (5 + index % 4) * 4) % height)
        size = 1 + index % 3
        draw.ellipse((x, y, x + size, y + size), fill=(255, 255, 255, 40 + index * 4 % 70))
    return image


def _text_block(
    image: Image.Image,
    title: str,
    subtitle: str,
    *,
    x: int,
    y: int,
    max_width: int,
    align: str = "center",
    title_size: int = 54,
    subtitle_size: int = 24,
    alpha: float = 1.0,
) -> int:
    draw = ImageDraw.Draw(image, "RGBA")
    title_font = load_font(title_size, "black")
    subtitle_font = load_font(subtitle_size, "regular")
    title_lines = wrap_text(draw, title, title_font, max_width, max_lines=3)
    subtitle_lines = wrap_text(draw, subtitle, subtitle_font, max_width, max_lines=3) if subtitle else []
    if align == "center":
        end_y = draw_centered_lines(
            draw,
            title_lines,
            center_x=x,
            y=y,
            font=title_font,
            fill=(255, 255, 255, int(255 * alpha)),
            line_gap=10,
            shadow=False,
        )
        if subtitle_lines:
            end_y = draw_centered_lines(
                draw,
                subtitle_lines,
                center_x=x,
                y=end_y + 12,
                font=subtitle_font,
                fill=(255, 255, 255, int(200 * alpha)),
                line_gap=8,
                shadow=False,
            )
        return end_y
    for line in title_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=title_font)
        tw, th = box[2] - box[0], box[3] - box[1]
        draw.text((x - tw, y), shaped, font=title_font, fill=(255, 255, 255, int(255 * alpha)))
        y += th + 10
    y += 8
    for line in subtitle_lines:
        shaped = shape_fa(line)
        box = draw.textbbox((0, 0), shaped, font=subtitle_font)
        tw, th = box[2] - box[0], box[3] - box[1]
        draw.text((x - tw, y), shaped, font=subtitle_font, fill=(255, 255, 255, int(195 * alpha)))
        y += th + 8
    return y


@lru_cache(maxsize=24)
def _photo(path: str, width: int, height: int) -> Image.Image:
    try:
        source = Image.open(path).convert("RGB")
        return ImageOps.fit(source, (width, height), method=Image.Resampling.LANCZOS)
    except Exception:
        return Image.new("RGB", (width, height), (20, 20, 24))


def _photo_frame(path: str, width: int, height: int, progress: float) -> Image.Image:
    """Slow editorial push-in/pan on a research photograph."""
    width, height = max(16, width), max(16, height)
    base = _photo(path, width, height)
    zoom = 1.045 + 0.035 * max(0.0, min(1.0, progress))
    crop_w, crop_h = int(width / zoom), int(height / zoom)
    room_x, room_y = width - crop_w, height - crop_h
    x = int(room_x * (0.25 + 0.45 * progress))
    y = int(room_y * 0.45)
    return base.resize((width, height), Image.Resampling.BILINEAR).transform(
        (width, height),
        Image.Transform.AFFINE,
        (1 / zoom, 0, x, 0, 1 / zoom, y),
        resample=Image.Resampling.BICUBIC,
    )


def _darken(image: Image.Image, amount: int) -> None:
    overlay = Image.new("RGBA", image.size, (4, 4, 8, max(0, min(240, amount))))
    image.alpha_composite(overlay)


def _gradient_panel(image: Image.Image, *, side: str, color: tuple[int, int, int]) -> None:
    width, height = image.size
    layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    if side == "bottom":
        steps = max(1, height)
        for index in range(steps):
            alpha = int(235 * (index / steps) ** 1.5)
            draw.line((0, index, width, index), fill=(*color, alpha))
    elif side == "right":
        steps = max(1, width)
        for index in range(steps):
            alpha = int(242 * (index / steps) ** 1.3)
            draw.line((index, 0, index, height), fill=(*color, alpha))
    else:
        steps = max(1, width)
        for index in range(steps):
            alpha = int(242 * (1 - index / steps) ** 1.3)
            draw.line((index, 0, index, height), fill=(*color, alpha))
    image.alpha_composite(layer)


def _credit(image: Image.Image, text: str, *, right: int, bottom: int, width: int) -> None:
    if not text:
        return
    font = load_font(max(10, int(width * 0.012)), "regular")
    label = f"منبع تصویر: {text}"[:64]
    shaped = shape_fa(label)
    box = ImageDraw.Draw(image).textbbox((0, 0), shaped, font=font)
    ImageDraw.Draw(image, "RGBA").text(
        (right - (box[2] - box[0]), bottom - (box[3] - box[1])),
        shaped,
        font=font,
        fill=(255, 255, 255, 155),
    )


def _render_scene(
    scene: dict,
    *,
    width: int,
    height: int,
    local_time: float,
    scene_index: int,
    scene_count: int,
) -> Image.Image:
    if scene.get("design"):
        return render_designed_scene(
            scene,
            width=width,
            height=height,
            local_time=local_time,
            scene_index=scene_index,
            scene_count=scene_count,
        )
    image = _base_scene(scene, width, height, local_time)
    draw = ImageDraw.Draw(image, "RGBA")
    colors = _scene_colors(scene)
    accent, light = colors[2], colors[3]
    appear = _ease_out(local_time / 0.7)
    margin = int(width * 0.07)
    top = int(height * 0.065)

    brand_font = load_font(max(11, int(width * 0.014)), "medium")
    draw.text((margin, top), "SIMORGH / DIRECTOR", font=brand_font, fill=(255, 255, 255, 150))
    counter = f"{scene_index + 1:02d} — {scene_count:02d}"
    counter_box = draw.textbbox((0, 0), counter, font=brand_font)
    draw.text((width - margin - (counter_box[2] - counter_box[0]), top), counter, font=brand_font, fill=(255, 255, 255, 130))

    layout = scene["layout"]
    image_path = scene.get("image_path")
    if layout == "quote" and not image_path:
        layout = "quote_graphic"
    elif layout in {"photo", "split", "collage"} and not image_path:
        layout = "art"

    if layout == "art":
        vertical = height > width
        art_category = scene.get("art_category") or "abstract"
        if vertical:
            art_box = (int(width * 0.08), int(height * 0.12), int(width * 0.92), int(height * 0.54))
            draw_topic_art(draw, art_category, art_box, colors, min(1.0, local_time / 5), int(scene.get("style") or 0))
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=width // 2,
                y=int(height * 0.61) + int((1 - appear) * 26),
                max_width=int(width * 0.84),
                title_size=max(34, int(width * 0.068)),
                subtitle_size=max(18, int(width * 0.028)),
                alpha=appear,
            )
        else:
            art_box = (int(width * 0.05), int(height * 0.16), int(width * 0.55), int(height * 0.84))
            draw_topic_art(draw, art_category, art_box, colors, min(1.0, local_time / 5), int(scene.get("style") or 0))
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=int(width * 0.93),
                y=int(height * 0.30) + int((1 - appear) * 24),
                max_width=int(width * 0.39),
                align="right",
                title_size=max(34, int(width * 0.045)),
                subtitle_size=max(17, int(width * 0.022)),
                alpha=appear,
            )
        eyebrow_font = load_font(max(11, int(width * 0.014)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        draw.text((margin, height - int(height * 0.08)), shaped, font=eyebrow_font, fill=(*light, 180))

    elif layout == "chapter":
        number = f"{scene_index:02d}"
        number_font = load_font(max(90, int(min(width, height) * 0.34)), "black")
        draw.text((int(width * 0.07), int(height * 0.15)), number, font=number_font, fill=(*light, int(45 * appear)))
        art_box = (int(width * 0.05), int(height * 0.16), int(width * 0.52), int(height * 0.84))
        if height > width:
            art_box = (int(width * 0.18), int(height * 0.13), int(width * 0.88), int(height * 0.52))
        draw_topic_art(draw, scene.get("art_category") or "abstract", art_box, colors, min(1.0, local_time / 4), int(scene.get("style") or 0))
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=int(width * (0.50 if height > width else 0.92)),
            y=int(height * (0.59 if height > width else 0.32)),
            max_width=int(width * (0.84 if height > width else 0.42)),
            align="center" if height > width else "right",
            title_size=max(36, int(width * (0.068 if height > width else 0.047))),
            subtitle_size=max(17, int(width * 0.023)),
            alpha=appear,
        )

    elif layout == "quote_graphic":
        art_box = (int(width * 0.52), int(height * 0.12), int(width * 1.02), int(height * 0.90))
        if height > width:
            art_box = (int(width * 0.20), int(height * 0.08), int(width * 0.95), int(height * 0.58))
        draw_topic_art(draw, scene.get("art_category") or "abstract", art_box, colors, min(1.0, local_time / 5), int(scene.get("style") or 0))
        if height > width:
            _gradient_panel(image, side="bottom", color=colors[0])
            text_y = int(height * 0.59)
            text_x = width // 2
            text_width = int(width * 0.84)
            align = "center"
        else:
            _gradient_panel(image, side="left", color=colors[0])
            text_y = int(height * 0.29)
            text_x = int(width * 0.47)
            text_width = int(width * 0.40)
            align = "right"
        _text_block(
            image,
            "«" + scene["title"] + "»",
            scene["subtitle"],
            x=text_x,
            y=text_y + int((1 - appear) * 25),
            max_width=text_width,
            align=align,
            title_size=max(32, int(width * (0.060 if height > width else 0.040))),
            subtitle_size=max(17, int(width * 0.022)),
            alpha=appear,
        )
        eyebrow_font = load_font(max(11, int(width * 0.013)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        draw.text((margin, height - int(height * 0.08)), shaped, font=eyebrow_font, fill=(*light, 190))

    elif layout == "photo":
        photo = _photo_frame(str(image_path), width, height, min(1.0, local_time / 7))
        image.paste(photo)
        vertical = height > width
        if vertical:
            _gradient_panel(image, side="bottom", color=colors[0])
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=width // 2,
                y=int(height * 0.60) + int((1 - appear) * 32),
                max_width=int(width * 0.84),
                title_size=max(36, int(width * 0.078)),
                subtitle_size=max(19, int(width * 0.029)),
                alpha=appear,
            )
        else:
            _gradient_panel(image, side="right", color=colors[0])
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=int(width * 0.92),
                y=int(height * 0.29) + int((1 - appear) * 28),
                max_width=int(width * 0.48),
                align="right",
                title_size=max(36, int(width * 0.050)),
                subtitle_size=max(18, int(width * 0.023)),
                alpha=appear,
            )
        eyebrow_font = load_font(max(11, int(width * 0.014)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        draw.text((margin, height - int(height * 0.105)), shaped, font=eyebrow_font, fill=(*light, 200))
        _credit(image, scene.get("image_credit") or "", right=width - margin, bottom=height - int(height * 0.06), width=width)

    elif layout == "split":
        vertical = height > width
        if vertical:
            photo_height = int(height * 0.53)
            photo = _photo_frame(str(image_path), width, photo_height, min(1.0, local_time / 7))
            image.paste(photo, (0, 0))
            _gradient_panel(image, side="bottom", color=colors[0])
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=width // 2,
                y=int(height * 0.60) + int((1 - appear) * 28),
                max_width=int(width * 0.84),
                title_size=max(34, int(width * 0.066)),
                subtitle_size=max(18, int(width * 0.029)),
                alpha=appear,
            )
        else:
            photo_width = int(width * 0.56)
            photo = _photo_frame(str(image_path), photo_width, height, min(1.0, local_time / 7))
            image.paste(photo, (0, 0))
            _gradient_panel(image, side="right", color=colors[0])
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=int(width * 0.92),
                y=int(height * 0.31) + int((1 - appear) * 28),
                max_width=int(width * 0.40),
                align="right",
                title_size=max(34, int(width * 0.043)),
                subtitle_size=max(17, int(width * 0.021)),
                alpha=appear,
            )
        if scene.get("secondary_image"):
            small_w = int(width * (0.28 if vertical else 0.20))
            small_h = int(height * (0.17 if vertical else 0.24))
            inset = _photo_frame(str(scene["secondary_image"]), small_w, small_h, min(1.0, local_time / 7))
            x = int(width * 0.06) if vertical else int(width * 0.51)
            y = int(height * 0.07)
            frame = Image.new("RGBA", (small_w + 10, small_h + 10), (255, 255, 255, 150))
            frame.paste(inset, (5, 5))
            image.alpha_composite(frame, (x, y))
        eyebrow_font = load_font(max(11, int(width * 0.013)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        draw.text((margin, height - int(height * 0.085)), shaped, font=eyebrow_font, fill=(*light, 180))
        _credit(image, scene.get("image_credit") or "", right=width - margin, bottom=height - int(height * 0.045), width=width)

    elif layout == "collage":
        vertical = height > width
        if vertical:
            first_h, second_h = int(height * 0.42), int(height * 0.26)
            first = _photo_frame(str(image_path), width, first_h, min(1.0, local_time / 7))
            image.paste(first, (0, 0))
            if scene.get("secondary_image"):
                second = _photo_frame(str(scene["secondary_image"]), width, second_h, min(1.0, local_time / 8))
                image.paste(second, (0, first_h))
            _gradient_panel(image, side="bottom", color=colors[0])
            text_y = int(height * 0.72) + int((1 - appear) * 24)
            title_size = max(34, int(width * 0.069))
            subtitle_size = max(18, int(width * 0.028))
            text_x = width // 2
            text_width = int(width * 0.84)
            text_align = "center"
        else:
            first_w = int(width * 0.66)
            first = _photo_frame(str(image_path), first_w, height, min(1.0, local_time / 7))
            image.paste(first, (0, 0))
            if scene.get("secondary_image"):
                second_w = width - first_w
                second = _photo_frame(str(scene["secondary_image"]), second_w, height, min(1.0, local_time / 8))
                image.paste(second, (first_w, 0))
            _gradient_panel(image, side="bottom", color=colors[0])
            text_y = int(height * 0.62) + int((1 - appear) * 24)
            title_size = max(36, int(width * 0.050))
            subtitle_size = max(18, int(width * 0.022))
            text_x = int(width * 0.93)
            text_width = int(width * 0.46)
            text_align = "right"
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=text_x,
            y=text_y,
            max_width=text_width,
            align=text_align,
            title_size=title_size,
            subtitle_size=subtitle_size,
            alpha=appear,
        )
        _credit(image, scene.get("image_credit") or "", right=width - margin, bottom=height - int(height * 0.055), width=width)

    elif layout == "quote":
        photo = _photo_frame(str(image_path), width, height, min(1.0, local_time / 8))
        image.paste(photo)
        _darken(image, 125)
        box = (int(width * 0.08), int(height * 0.20), int(width * 0.92), int(height * 0.79))
        draw.rounded_rectangle(box, radius=max(18, width // 45), fill=(*colors[0], int(210 * appear)), outline=(255, 255, 255, 70), width=2)
        _text_block(
            image,
            "«" + scene["title"] + "»",
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.33) + int((1 - appear) * 22),
            max_width=int(width * 0.77),
            title_size=max(34, int(width * (0.055 if width > height else 0.064))),
            subtitle_size=max(17, int(width * 0.022)),
            alpha=appear,
        )
        eyebrow_font = load_font(max(11, int(width * 0.013)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        draw.text((box[0] + 26, box[1] + 22), shaped, font=eyebrow_font, fill=(*light, 210))
        _credit(image, scene.get("image_credit") or "", right=width - margin, bottom=height - int(height * 0.05), width=width)

    elif layout == "hero":
        icon_size = int(min(width, height) * 0.14)
        icon_box = (width // 2 - icon_size // 2, int(height * 0.19), width // 2 + icon_size // 2, int(height * 0.19) + icon_size)
        draw.ellipse((icon_box[0] - 22, icon_box[1] - 22, icon_box[2] + 22, icon_box[3] + 22), fill=(*accent, 35), outline=(*light, 80), width=2)
        if scene.get("art_category"):
            draw_topic_art(draw, scene.get("art_category") or "abstract", icon_box, colors, min(1.0, local_time / 4), int(scene.get("style") or 0))
        else:
            draw_icon(draw, scene["icon"], icon_box, (*light, int(235 * appear)), width=max(3, width // 240))
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.43) + int((1 - appear) * 40),
            max_width=int(width * 0.83),
            title_size=max(42, int(width * 0.074)),
            subtitle_size=max(20, int(width * 0.026)),
            alpha=appear,
        )
        eyebrow_font = load_font(max(11, int(width * 0.014)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        box = draw.textbbox((0, 0), shaped, font=eyebrow_font)
        draw.text(((width - (box[2] - box[0])) / 2, height * 0.84), shaped, font=eyebrow_font, fill=(*light, 190))

    elif layout == "feature":
        vertical = height > width
        icon_size = int(min(width, height) * (0.28 if vertical else 0.32))
        icon_center_x = width // 2 if vertical else int(width * 0.25)
        icon_center_y = int(height * 0.29) if vertical else height // 2
        pulse = 1 + 0.04 * math.sin(local_time * 3)
        radius = int(icon_size * 0.62 * pulse)
        draw.ellipse(
            (icon_center_x - radius, icon_center_y - radius, icon_center_x + radius, icon_center_y + radius),
            fill=(*accent, 26),
            outline=(*light, 75),
            width=2,
        )
        icon_box = (
            icon_center_x - icon_size // 2,
            icon_center_y - icon_size // 2,
            icon_center_x + icon_size // 2,
            icon_center_y + icon_size // 2,
        )
        if scene.get("art_category"):
            draw_topic_art(draw, scene.get("art_category") or "abstract", icon_box, colors, min(1.0, local_time / 4), int(scene.get("style") or 0))
        else:
            draw_icon(draw, scene["icon"], icon_box, (*light, 235), width=max(4, width // 200))
        if vertical:
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=width // 2,
                y=int(height * 0.56),
                max_width=int(width * 0.84),
                title_size=max(34, int(width * 0.064)),
                subtitle_size=max(18, int(width * 0.028)),
                alpha=appear,
            )
        else:
            _text_block(
                image,
                scene["title"],
                scene["subtitle"],
                x=int(width * 0.90),
                y=int(height * 0.34),
                max_width=int(width * 0.52),
                align="right",
                title_size=max(34, int(width * 0.049)),
                subtitle_size=max(18, int(width * 0.022)),
                alpha=appear,
            )

    elif layout == "cards":
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.17),
            max_width=int(width * 0.85),
            title_size=max(32, int(width * 0.045)),
            subtitle_size=max(17, int(width * 0.021)),
            alpha=appear,
        )
        bullets = (scene.get("bullets") or [])[:3]
        vertical = height > width
        if vertical:
            card_width = width - margin * 2
            card_height = int(height * 0.105)
            gap = 13
            start_y = int(height * 0.45)
            for index, bullet in enumerate(bullets):
                card_appear = _ease_out((local_time - 0.22 - index * 0.13) / 0.65)
                x = margin
                y = start_y + index * (card_height + gap) + int((1 - card_appear) * 35)
                draw.rounded_rectangle(
                    (x, y, x + card_width, y + card_height),
                    radius=18,
                    fill=(255, 255, 255, int(17 * card_appear)),
                    outline=(255, 255, 255, int(45 * card_appear)),
                    width=1,
                )
                number_font = load_font(max(18, int(width * 0.036)), "black")
                draw.text((x + 18, y + card_height // 2 - 15), f"0{index + 1}", font=number_font, fill=(*light, int(180 * card_appear)))
                bullet_font = load_font(max(18, int(width * 0.035)), "bold")
                lines = wrap_text(draw, bullet, bullet_font, card_width - 115, max_lines=2)
                text_y = y + int(card_height * 0.25)
                for line in lines:
                    shaped = shape_fa(line)
                    b = draw.textbbox((0, 0), shaped, font=bullet_font)
                    draw.text((x + card_width - 22 - (b[2] - b[0]), text_y), shaped, font=bullet_font, fill=(255, 255, 255, int(235 * card_appear)))
                    text_y += (b[3] - b[1]) + 8
        else:
            gap = int(width * 0.025)
            card_width = int((width - margin * 2 - gap * 2) / 3)
            card_height = int(height * 0.34)
            start_y = int(height * 0.50)
            for index, bullet in enumerate(bullets):
                delay = index * 0.13
                card_appear = _ease_out((local_time - 0.22 - delay) / 0.65)
                x = margin + index * (card_width + gap)
                y = start_y + int((1 - card_appear) * 45)
                draw.rounded_rectangle(
                    (x, y, x + card_width, y + card_height),
                    radius=20,
                    fill=(255, 255, 255, int(17 * card_appear)),
                    outline=(255, 255, 255, int(45 * card_appear)),
                    width=1,
                )
                number_font = load_font(max(20, int(width * 0.032)), "black")
                draw.text((x + 18, y + 16), f"0{index + 1}", font=number_font, fill=(*light, int(180 * card_appear)))
                bullet_font = load_font(max(17, int(width * 0.022)), "bold")
                lines = wrap_text(draw, bullet, bullet_font, card_width - 36, max_lines=3)
                draw_centered_lines(
                    draw,
                    lines,
                    center_x=x + card_width // 2,
                    y=y + int(card_height * 0.45),
                    font=bullet_font,
                    fill=(255, 255, 255, int(235 * card_appear)),
                    line_gap=8,
                    shadow=False,
                )

    elif layout == "terminal":
        window = (margin, int(height * 0.18), width - margin, int(height * 0.80))
        draw.rounded_rectangle(window, radius=22, fill=(5, 7, 13, 205), outline=(255, 255, 255, 42), width=1)
        draw.rounded_rectangle((window[0], window[1], window[2], window[1] + 46), radius=22, fill=(255, 255, 255, 16))
        for index, color in enumerate(((255, 105, 115), (255, 200, 90), (90, 220, 160))):
            draw.ellipse((window[0] + 18 + index * 22, window[1] + 17, window[0] + 28 + index * 22, window[1] + 27), fill=(*color, 220))
        mono = load_font(max(14, int(width * 0.019)), "medium")
        lines = ["$ arta run --autonomous", *scene.get("bullets", []), "✓ render completed"]
        y = window[1] + 72
        for index, line in enumerate(lines):
            reveal = _ease_out((local_time - 0.25 - index * 0.22) / 0.4)
            if reveal <= 0:
                continue
            display = line[: int(len(line) * reveal)]
            color_fill = (*light, 225) if index == 0 else (190, 255, 214, 220) if "✓" in line else (220, 224, 238, 205)
            draw.text((window[0] + 26, y), display, font=mono, fill=color_fill)
            y += int(height * 0.085)
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.84),
            max_width=int(width * 0.85),
            title_size=max(20, int(width * 0.027)),
            subtitle_size=max(14, int(width * 0.016)),
            alpha=appear,
        )

    else:  # outro
        icon_size = int(min(width, height) * 0.20)
        box = (width // 2 - icon_size // 2, int(height * 0.19), width // 2 + icon_size // 2, int(height * 0.19) + icon_size)
        draw_icon(draw, "logo", box, (*light, int(245 * appear)), width=max(4, width // 190))
        _text_block(
            image,
            scene["title"],
            scene["subtitle"],
            x=width // 2,
            y=int(height * 0.52),
            max_width=int(width * 0.82),
            title_size=max(38, int(width * 0.060)),
            subtitle_size=max(16, int(width * 0.019)),
            alpha=appear,
        )
        eyebrow_font = load_font(max(11, int(width * 0.014)), "medium")
        shaped = shape_fa(scene["eyebrow"])
        b = draw.textbbox((0, 0), shaped, font=eyebrow_font)
        draw.text(((width - (b[2] - b[0])) / 2, height * 0.82), shaped, font=eyebrow_font, fill=(255, 255, 255, 150))

    rail_y = height - max(12, int(height * 0.018))
    segment_width = width / scene_count
    for index in range(scene_count):
        color = (*light, 220) if index == scene_index else (255, 255, 255, 35)
        draw.rectangle((int(index * segment_width), rail_y, int((index + 1) * segment_width) - 2, rail_y + 3), fill=color)
    return image.convert("RGB")


def _transition_frame(
    previous: Image.Image,
    current: Image.Image,
    alpha: float,
    *,
    kind: int,
    width: int,
    height: int,
) -> Image.Image:
    alpha = max(0.0, min(1.0, alpha))
    if kind == 1:
        mask = Image.new("L", (width, height), 0)
        reveal = int(width * alpha)
        if reveal > 0:
            mask.paste(255, (0, 0, reveal, height))
        return Image.composite(current, previous, mask)
    if kind == 2:
        combined = previous.copy()
        offset = int(width * (1 - alpha))
        combined.paste(current, (offset, 0))
        return combined
    if kind == 3:
        if alpha < 0.5:
            return Image.blend(previous, Image.new("RGB", (width, height), (0, 0, 0)), alpha * 2)
        return Image.blend(Image.new("RGB", (width, height), (0, 0, 0)), current, (alpha - 0.5) * 2)
    return Image.blend(previous, current, alpha)


def create_directed_video(
    output_path: Path,
    *,
    prompt: str,
    aspect: str = "16:9",
    total_duration: float | None = None,
    sound: bool = True,
    headline: str | None = None,
    subtitle: str | None = None,
    subject: str | None = None,
    research: dict | None = None,
    seed: int = 0,
    music_source: str | None = None,
    music_start: float | None = None,
    music_end: float | None = None,
    music_query: str | None = None,
    progress: ProgressCallback | None = None,
) -> dict:
    scenes = build_storyboard(
        prompt,
        aspect=aspect,
        total_duration=total_duration,
        headline=headline,
        subtitle=subtitle,
        subject=subject,
        research=research,
        seed=seed,
    )
    fps = 24
    transition = 0.22 + (seed % 4) * 0.07
    width, height, out_width, out_height = _render_dimensions(aspect)
    timeline: list[tuple[float, float, dict]] = []
    cursor = 0.0
    for scene in scenes:
        timeline.append((cursor, cursor + scene["duration"], scene))
        cursor += scene["duration"]
    duration = cursor
    total_frames = int(duration * fps)

    music_path = TMP_DIR / f"simorgh-director-{output_path.stem}.wav"
    music_info: dict = {"source": "Simorgh Original", "generated": True}
    if sound:
        from .search_service import detect_mood

        mood = detect_mood(music_query or prompt)
        explicit_mood = any(
            word in (music_query or prompt).lower()
            for word in ("آرام", "relax", "calm", "نرم", "پیانو", "حماس", "epic", "cinematic", "فضا", "ambient", "chill", "مدیتیشن", "پرانرژی", "energy")
        )
        if not explicit_mood:
            mood = ("calm", "ambient", "epic", "energy")[seed % 4]
        generate_music(music_path, mood=mood, duration=min(90, duration + 1), seed=seed % 100000)
        music_info = {"source": "Simorgh Original", "generated": True, "mood": mood}
        if music_source and Path(music_source).is_file():
            excerpt_path = TMP_DIR / f"simorgh-director-{output_path.stem}-excerpt.wav"
            source_start = max(0.0, float(music_start or 0.0))
            requested_end = float(music_end) if music_end is not None else None
            source_duration = max(0.5, duration + 0.3)
            if requested_end is not None and requested_end > source_start:
                source_duration = min(max(0.5, requested_end - source_start), max(0.5, duration + 0.3))
            command = [
                ffmpeg_exe(), "-hide_banner", "-y", "-loglevel", "error",
                "-ss", f"{source_start:.3f}",
                "-i", str(music_source),
                "-t", f"{source_duration:.3f}",
                "-vn", "-ac", "2", "-ar", "44100",
                "-af", "afade=t=in:st=0:d=0.18,afade=t=out:st="
                + f"{max(0.1, source_duration - 0.45):.3f}:d=0.45,loudnorm=I=-16:TP=-1.5:LRA=11",
                str(excerpt_path),
            ]
            try:
                subprocess.run(command, capture_output=True, timeout=45, check=True)
                if excerpt_path.exists() and excerpt_path.stat().st_size > 1024:
                    excerpt_path.replace(music_path)
                    music_info = {
                        "source": "user-provided",
                        "generated": False,
                        "start": round(source_start, 3),
                        "end": round(source_start + source_duration, 3),
                        "query": music_query,
                    }
            except Exception:
                # Keep the generated soundtrack, but never pretend that the
                # requested source excerpt was used.
                music_info = {
                    **music_info,
                    "requested_source": str(music_source),
                    "requested_start": source_start,
                    "requested_end": requested_end,
                    "source_error": "excerpt-unavailable",
                }
                excerpt_path.unlink(missing_ok=True)

    command = [
        ffmpeg_exe(),
        "-hide_banner",
        "-y",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "-",
    ]
    if sound:
        command.extend(["-i", str(music_path)])
    command.extend(
        [
            "-vf",
            f"scale={out_width}:{out_height}:flags=lanczos,format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-movflags",
            "+faststart",
        ]
    )
    if sound:
        command.extend(["-c:a", "aac", "-b:a", "144k", "-shortest"])
    else:
        command.append("-an")
    command.append(str(output_path))

    process = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    errors: list[str] = []

    def read_errors() -> None:
        assert process.stderr is not None
        for raw in process.stderr:
            errors.append(raw.decode("utf-8", errors="replace"))

    thread = threading.Thread(target=read_errors, daemon=True)
    thread.start()
    poster_path = output_path.with_suffix(".jpg")
    try:
        assert process.stdin is not None
        for frame_index in range(total_frames):
            global_time = frame_index / fps
            scene_index = 0
            for index, (start, end, _) in enumerate(timeline):
                if start <= global_time < end:
                    scene_index = index
                    break
            start, end, scene = timeline[scene_index]
            local = max(0.0, global_time - start)
            frame = _render_scene(
                scene,
                width=width,
                height=height,
                local_time=local,
                scene_index=scene_index,
                scene_count=len(timeline),
            )
            if scene_index > 0 and local < transition:
                previous = timeline[scene_index - 1][2]
                previous_frame = _render_scene(
                    previous,
                    width=width,
                    height=height,
                    local_time=previous["duration"],
                    scene_index=scene_index - 1,
                    scene_count=len(timeline),
                )
                alpha = _ease_out(local / transition)
                design_id = str(scene.get("design", {}).get("id") or "")
                transition_kinds = {
                    "swiss": 1, "mono": 1, "noir": 3, "violet": 3,
                    "kinetic": 2, "botanical": 0, "desert": 0, "blueprint": 1,
                }
                frame = _transition_frame(
                    previous_frame,
                    frame,
                    alpha,
                    kind=transition_kinds.get(design_id, (seed + scene_index) % 4),
                    width=width,
                    height=height,
                )
            if frame_index == int(total_frames * 0.58):
                frame.save(poster_path, quality=91)
            process.stdin.write(frame.tobytes())
            if progress and frame_index % max(1, fps // 2) == 0:
                progress(0.03 + 0.94 * frame_index / total_frames, f"صحنهٔ {scene_index + 1} از {len(timeline)}")
        process.stdin.close()
    except BrokenPipeError as exc:
        raise MediaError("رمزگذار ویدیو هنگام ساخت ویدیوی خودکار متوقف شد.") from exc
    return_code = process.wait()
    thread.join(timeout=2)
    music_path.unlink(missing_ok=True)
    if return_code != 0:
        raise MediaError("ساخت ویدیوی خودکار ناموفق بود.\n" + "".join(errors)[-3000:])
    if progress:
        progress(1.0, "ویدیوی چندصحنه‌ای رندر شد")
    return {
        "media": probe_media(output_path),
        "poster": str(poster_path),
        "duration": round(duration, 3),
        "scene_count": len(scenes),
        "scenes": [
            {
                "title": scene["title"],
                "layout": scene["layout"],
                "duration": round(scene["duration"], 3),
                "visual_system": scene.get("visual_system"),
                "design_id": (scene.get("design") or {}).get("id"),
            }
            for scene in scenes
        ],
        "visual_system": scenes[0].get("visual_system") if scenes else None,
        "design_id": (scenes[0].get("design") or {}).get("id") if scenes else None,
        "music": music_info,
        "aspect": aspect,
        "width": out_width,
        "height": out_height,
    }
