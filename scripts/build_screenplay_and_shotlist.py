#!/usr/bin/env python3
"""Single source of truth for VANGAR Shahnameh Episode 1 screenplay, continuity bible, shotlist, and SRT."""

from __future__ import annotations

import argparse
from typing import Any

from common import (
    CHARACTER_BIBLE_PATH,
    END_CARD_DURATION_SEC,
    EPISODE_CODE,
    EPISODE_LABEL_FA,
    EPISODE_TITLE_FA,
    NEXT_EPISODE_FA,
    PLANNED_DURATION_SEC,
    SCREENPLAY_PATH,
    SHOTLIST_PATH,
    SRT_PATH,
    STORY_DURATION_SEC,
    ensure_dirs,
    load_json,
    save_json,
    utc_now_iso,
)

NEGATIVE_PROMPT = (
    "text, subtitles, captions, logo, watermark, signature, letters, gibberish writing, "
    "modern objects, modern clothing, wristwatch, electricity, medieval European plate armor, "
    "modern golden crown, fantasy glowing runes, cartoon, anime, 3d toy CGI, plastic skin, "
    "deformed face, extra limbs, extra fingers, duplicate characters, static frame, freeze frame, "
    "slideshow, Ken Burns zoom on still image, gore, blood splatter, dismemberment, blurry, jitter, flicker"
)

STYLE_ANCHOR = (
    "Epic ancient Persian mythic cinema, shot on 35mm anamorphic lens, naturalistic film grain, "
    "authentic ancient Iranian highlands inspired by the Alborz mountains, tactile wool, raw leather, "
    "fur, and hammered bronze craftsmanship, atmospheric depth, dramatic golden dawn light contrasted "
    "with cold slate-blue shadow, realistic physics and fluid continuous motion, zero text or logos"
)

CHARACTER_BIBLE: dict[str, Any] = {
    "episode": EPISODE_CODE,
    "title_fa": EPISODE_TITLE_FA,
    "label_fa": EPISODE_LABEL_FA,
    "world": {
        "setting": "Mythic ancient Iran, rugged Alborz mountain peaks, windswept rocky passes, ancient misty cypress forests, early tribal dawn.",
        "palette": {
            "dawn_gold": "#D4A44A",
            "ember_amber": "#C96A28",
            "slate_shadow": "#1F2937",
            "deep_obsidian": "#0B0D10",
            "ash_mist": "#7D8590",
        },
        "forbidden": [
            "modern crowns",
            "European medieval plate armor",
            "modern objects or buildings",
            "meaningless text or fake logos",
            "cartoon or video-game aesthetics",
            "graphic gore or blood splatter",
        ],
    },
    "characters": {
        "keyumars": {
            "name_fa": "کیومرث",
            "role": "نخستین شاه در جهان اسطوره‌ای ایران",
            "seed_family": 100100,
            "prompt_desc": (
                "Keyumars, an elderly dignified mythic ancient Persian first king in his late sixties, "
                "long silver-grey beard and windswept shoulder-length grey hair, deeply weathered noble face "
                "with calm wise dark eyes, wearing a heavy hand-stitched dark brown wolf-fur and raw ochre "
                "leather robe fastened with a hammered bronze pin, no crown and no European armor"
            ),
        },
        "siyamak": {
            "name_fa": "سیامک",
            "role": "پسر جوان و دلاور کیومرث",
            "seed_family": 200200,
            "prompt_desc": (
                "Siyamak, a valiant athletic young ancient Persian warrior prince in his late twenties, "
                "short dark trimmed beard, fierce noble dark eyes, windblown dark hair tied partially back, "
                "wearing consistent mythical Iranian lamellar leather-and-darkened-bronze armor over coarse "
                "slate linen, thick charcoal-black fur-trimmed cloak flowing in the wind, bronze-hilted ancient "
                "Persian sword, dark bay mountain horse with braided mane"
            ),
        },
        "dive_siah": {
            "name_fa": "دیو سیاه",
            "role": "دشمن عظیم و هراس‌انگیز",
            "seed_family": 300300,
            "prompt_desc": (
                "Div-e Siah, a towering terrifying serious mythic ancient Persian dark demon warrior, "
                "massive muscular silhouette clad in charred obsidian-ash skin fused with jagged blackened iron "
                "ancient plates, two sparse swept-back weathered dark horns, dim ember-red eyes glowing faintly "
                "under heavy brow shadows, wielding a heavy jagged dark iron war blade, realistic horror gravitas, "
                "not cartoonish"
            ),
        },
        "hushang": {
            "name_fa": "هوشنگ",
            "role": "پسر سیامک و نوهٔ کیومرث",
            "seed_family": 400400,
            "prompt_desc": (
                "Hushang, a grieving yet fiercely resolute young ancient Persian prince around twenty years old, "
                "faint dark stubble, expressive determined dark eyes, windblown dark hair, wearing a humble ancient "
                "woven dark wool tunic, worn leather shoulder guard, and Siyamak's tattered charcoal-black "
                "fur-trimmed cloak draped over his shoulders"
            ),
        },
    },
}

C = CHARACTER_BIBLE["characters"]

AUDIO_CUES: list[dict[str, Any]] = [
    {
        "id": "C01",
        "scene": 1,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 0.9,
        "end_sec": 6.4,
        "subtitle_text": "به نام خداوند جان و خرد، کزین برتر اندیشه برنگذرد.",
        "tts_text": "به نامِ خداوندِ جان و خِرَد، کَزین بَرتر اندیشه بَر نَگذَرَد.",
    },
    {
        "id": "C02",
        "scene": 2,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 7.6,
        "end_sec": 16.4,
        "subtitle_text": "آنگاه که جهان هنوز جوان بود، کیومرث بر فراز کوهساران برآمد؛ نخستین شاه و نگهبان مردمان.",
        "tts_text": "آنگاه که جهان هنوز جوان بود، کَیومَرث بر فرازِ کوهساران برآمد؛ نخستین شاه و نگهبانِ مردمان.",
    },
    {
        "id": "C03",
        "scene": 3,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 17.5,
        "end_sec": 22.1,
        "subtitle_text": "در کنار او، سیامک، فرزند دلیرش، پاسدار مردم شد.",
        "tts_text": "در کنارِ او، سیامَک، فرزندِ دلیرش، پاسدارِ مردم شد.",
    },
    {
        "id": "C04",
        "scene": 3,
        "speaker": "siyamak",
        "speaker_fa": "سیامک",
        "is_added_dialogue": True,
        "start_sec": 22.5,
        "end_sec": 26.6,
        "subtitle_text": "سیامک: «تا جان در تن دارم، از مردمان پاسداری می‌کنم.»",
        "tts_text": "تا جان در تن دارم، از مردمان پاسداری می‌کنم.",
    },
    {
        "id": "C05",
        "scene": 4,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 27.6,
        "end_sec": 36.2,
        "subtitle_text": "اما در تاریکی، دیوی سیاه در کمین بود؛ دشمنی که آرامش جهان نوپا را برنمی‌تابید.",
        "tts_text": "اما در تاریکی، دیوی سیاه در کمین بود؛ دشمنی که آرامشِ جهانِ نوپا را بَرنمی‌تابید.",
    },
    {
        "id": "C06",
        "scene": 5,
        "speaker": "keyumars",
        "speaker_fa": "کیومرث",
        "is_added_dialogue": True,
        "start_sec": 37.8,
        "end_sec": 42.3,
        "subtitle_text": "کیومرث: «فرزندم، خرد را پیشاپیش شمشیرت بگذار.»",
        "tts_text": "فرزندم، خِرَد را پیشاپیشِ شمشیرت بگذار.",
    },
    {
        "id": "C07",
        "scene": 5,
        "speaker": "siyamak",
        "speaker_fa": "سیامک",
        "is_added_dialogue": True,
        "start_sec": 43.2,
        "end_sec": 47.2,
        "subtitle_text": "سیامک: «برای آرامش مردم بازمی‌گردم.»",
        "tts_text": "برای آرامشِ مردم بازمی‌گردم.",
    },
    {
        "id": "C08",
        "scene": 6,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 48.6,
        "end_sec": 55.2,
        "subtitle_text": "در برابر دیو سیاه، سیامک بی‌هراس ایستاد. نبردی سهمگین درگرفت…",
        "tts_text": "در برابرِ دیوِ سیاه، سیامَک بی‌هراس ایستاد. نبردی سهمگین درگرفت.",
    },
    {
        "id": "C09",
        "scene": 7,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 62.7,
        "end_sec": 71.3,
        "subtitle_text": "اما سرنوشت، سخت‌تر از بازوی پهلوان بود. سیامک به دست دیو سیاه جان باخت و اندوه بر جهان نشست.",
        "tts_text": "اما سرنوشت، سخت‌تر از بازوی پهلوان بود. سیامَک به دستِ دیوِ سیاه جان باخت، و اندوه بر جهان نشست.",
    },
    {
        "id": "C10",
        "scene": 8,
        "speaker": "hushang",
        "speaker_fa": "هوشنگ",
        "is_added_dialogue": True,
        "start_sec": 72.7,
        "end_sec": 76.3,
        "subtitle_text": "هوشنگ: «خون پدر بی‌پاسخ نمی‌ماند.»",
        "tts_text": "خونِ پدر بی‌پاسخ نمی‌ماند.",
    },
    {
        "id": "C11",
        "scene": 8,
        "speaker": "narrator",
        "speaker_fa": "راوی",
        "is_added_dialogue": False,
        "start_sec": 76.9,
        "end_sec": 81.4,
        "subtitle_text": "و بدین‌سان، هوشنگ برای خون‌خواهی سیامک برخاست.",
        "tts_text": "و بدین‌سان، هوشَنگ برای خون‌خواهیِ سیامَک برخاست.",
    },
]

# 16 real Text-to-Video shots totaling exactly 82.0s (+ 6.0s end card = 88.0s episode)
SHOT_SPECS: list[dict[str, Any]] = [
    {
        "id": "S01_01",
        "scene": 1,
        "scene_title_fa": "سپیده‌دم جهان",
        "start_sec": 0.0,
        "end_sec": 7.0,
        "target_duration_sec": 7.0,
        "gen_duration_sec": 6.5,
        "seed": 100101,
        "grade": "dawn",
        "transition_out": "fade",
        "camera": "Sweeping high-altitude aerial drone glide descending smoothly from starry dark sky over jagged Alborz peaks toward rolling clouds",
        "characters": [],
        "prompt": (
            f"Deep starry pre-dawn darkness slowly brightening into the first narrow golden beam of sunrise cresting "
            f"jagged ancient Alborz mountain peaks. Continuous sweeping aerial camera gliding forward above rushing wind-swept "
            f"cloud rivers weaving between dark granite ridges. Wisps of golden mist ignite along the snowy summits while "
            f"shadows linger in the vast valleys below. Wide 24mm anamorphic lens, atmospheric haze, fast natural cloud drift, "
            f"grand mythic beginning. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S02_01",
        "scene": 2,
        "scene_title_fa": "نخستین شاه",
        "start_sec": 7.0,
        "end_sec": 12.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 100102,
        "grade": "dawn",
        "transition_out": "cut",
        "camera": "Low-angle wide crane push rising past huddled first humans toward Keyumars silhouetted against golden sunrise",
        "characters": ["keyumars"],
        "prompt": (
            f"{C['keyumars']['prompt_desc']}. He steps steadily onto the highest windswept Alborz ridge overlooking small groups "
            f"of ancient first people dressed in rough wool and animal pelts gazing up in awe from rocky ledges. His thick fur-and-leather "
            f"cloak billows vigorously in strong dawn wind while golden backlight glows through rising mountain mist and dust motes. "
            f"Continuous low-angle upward crane camera movement, 35mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S02_02",
        "scene": 2,
        "scene_title_fa": "نخستین شاه",
        "start_sec": 12.0,
        "end_sec": 17.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 100103,
        "grade": "dawn",
        "transition_out": "fade",
        "camera": "Slow reverent dolly push-in toward Keyumars medium close-up, shallow depth of field",
        "characters": ["keyumars"],
        "prompt": (
            f"Slow smooth dolly push-in toward a medium close-up of {C['keyumars']['prompt_desc']}. Standing tall on the mountain "
            f"crest at sunrise, he breathes calmly, gazes warmly down at his people, and lifts one weathered hand slightly in protection. "
            f"Silver beard hairs and wool cloak edges flutter briskly in the golden mountain breeze; drifting sunlit mist sweeps behind "
            f"him across distant peaks. Warm rim lighting, natural subtle facial micro-motion, 50mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S03_01",
        "scene": 3,
        "scene_title_fa": "پدر و پسر",
        "start_sec": 17.0,
        "end_sec": 22.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 200201,
        "grade": "dawn",
        "transition_out": "cut",
        "camera": "Gentle lateral tracking shot moving past ancient villagers to frame Keyumars and Siyamak side by side",
        "characters": ["keyumars", "siyamak"],
        "prompt": (
            f"Smooth lateral tracking camera sliding past ancient villagers tending rough wool tents on a sunlit highland plateau, "
            f"revealing {C['keyumars']['prompt_desc']} standing proudly beside {C['siyamak']['prompt_desc']}. Siyamak nods respectfully "
            f"and glances watchfully out toward the mountain valley as wind sweeps smoke from small morning campfires, fluttering cloaks, "
            f"and swaying dry highland grasses across the frame. Golden morning sunlight, 40mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S03_02",
        "scene": 3,
        "scene_title_fa": "پدر و پسر",
        "start_sec": 22.0,
        "end_sec": 27.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 200202,
        "grade": "dawn",
        "transition_out": "fade",
        "camera": "Dynamic parallel Steadicam tracking shot riding beside Siyamak galloping along a rocky mountain trail",
        "characters": ["siyamak"],
        "prompt": (
            f"Dynamic parallel tracking camera racing alongside {C['siyamak']['prompt_desc']} riding his muscular dark bay horse "
            f"at a powerful trot-to-canter along a narrow dusty Alborz mountain pass flanked by swaying scrub cypress branches and jagged "
            f"cliffs. Real hooves kick up billowing pale dust clouds, horse mane and tail stream in wind, dark charcoal cloak snaps fiercely "
            f"behind Siyamak as he leans forward scanning the horizon. Bright low morning sun raking across flying dust, 35mm anamorphic lens. "
            f"{STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S04_01",
        "scene": 4,
        "scene_title_fa": "سایهٔ دیو سیاه",
        "start_sec": 27.0,
        "end_sec": 32.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 300301,
        "grade": "cold_forest",
        "transition_out": "cut",
        "camera": "Unsettling slow handheld forward glide weaving between dark ancient trees through swirling ground fog",
        "characters": [],
        "prompt": (
            f"Cold dark primeval cypress and gnarled oak forest in the shadowed flank of the Alborz mountains at blue twilight. "
            f"Slow ominous handheld camera glides forward between wet moss-covered tree trunks while thick icy grey fog curls and pours "
            f"across fallen dark leaves. Wind rustles high skeletal branches, faint cold moonlight slices weakly through shifting mist, "
            f"birds startle briefly into shadow deep in the woods. Dreadful atmosphere, desaturated slate-teal palette, 28mm anamorphic lens. "
            f"{STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S04_02",
        "scene": 4,
        "scene_title_fa": "سایهٔ دیو سیاه",
        "start_sec": 32.0,
        "end_sec": 37.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 300302,
        "grade": "cold_forest",
        "transition_out": "fade",
        "camera": "Slow tense backward tracking shot retreating as Div-e Siah steps forward out of thick fog",
        "characters": ["dive_siah"],
        "prompt": (
            f"Slow tense dolly-out camera retreating through thick swirling cold fog as {C['dive_siah']['prompt_desc']} emerges heavily "
            f"from the dark forest shadows toward a faint pale opening of twilight. Thick tendrils of mist part around his massive shoulders "
            f"and horns with every deliberate pounding step, dead branches crack under his boots, dim ember-red eyes glint menacingly in darkness. "
            f"Heavy chilling breath billows faintly in icy air, eerie low contrast cold light, 35mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S05_01",
        "scene": 5,
        "scene_title_fa": "انتخاب سیامک",
        "start_sec": 37.0,
        "end_sec": 42.5,
        "target_duration_sec": 5.5,
        "gen_duration_sec": 5.5,
        "seed": 200203,
        "grade": "hearth",
        "transition_out": "cut",
        "camera": "Intimate shallow-focus medium close-up slowly arcing slightly around Siyamak buckling his leather armor",
        "characters": ["siyamak", "keyumars"],
        "prompt": (
            f"Warm flickering twilight firelight inside a stone-ringed ancient mountain shelter as dusk winds blow sparks past the background. "
            f"Slow arcing medium close-up on {C['siyamak']['prompt_desc']} tightening the weathered leather strap across his bronze-scale chest "
            f"armor and fastening his dark cloak pin with steady hands, eyes resolute and grave. Beside him in soft background foreground profile stands "
            f"{C['keyumars']['prompt_desc']} watching solemnly. Natural breathing, subtle cloth ripple from wind, floating tiny embers, 50mm anamorphic lens. "
            f"{STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S05_02",
        "scene": 5,
        "scene_title_fa": "انتخاب سیامک",
        "start_sec": 42.5,
        "end_sec": 48.0,
        "target_duration_sec": 5.5,
        "gen_duration_sec": 5.5,
        "seed": 100104,
        "grade": "hearth",
        "transition_out": "fade",
        "camera": "Gentle emotional close two-shot handheld breathing drift focusing on hands and eyes",
        "characters": ["keyumars", "siyamak"],
        "prompt": (
            f"Emotional close two-shot at twilight with subtle gentle handheld camera drift. {C['keyumars']['prompt_desc']} steps close and "
            f"rests his weathered hand firmly on the armored shoulder of {C['siyamak']['prompt_desc']}. Father and son lock calm sorrowful yet "
            f"courageous eye contact; natural blinks, quiet breathing, slight resolute nod from Siyamak. Cold blue dusk shadows wrap behind them "
            f"while warm amber hearth light flickers across their faces and fluttering cloak edges. 65mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S06_01",
        "scene": 6,
        "scene_title_fa": "نبرد نخست",
        "start_sec": 48.0,
        "end_sec": 52.5,
        "target_duration_sec": 4.5,
        "gen_duration_sec": 4.5,
        "seed": 200204,
        "grade": "battle",
        "transition_out": "cut",
        "camera": "Urgent handheld low tracking shot racing behind and turning toward Siyamak in the stormy rocky pass",
        "characters": ["siyamak", "dive_siah"],
        "prompt": (
            f"Stormy twilight inside a narrow jagged Alborz mountain gorge filled with howling wind and swirling dust. Urgent handheld camera tracks "
            f"rapidly as {C['siyamak']['prompt_desc']} arrives on horseback, leaps down smoothly onto stony ground, draws his gleaming ancient bronze-hilted "
            f"Persian sword, and plants his stance facing rolling black mist ahead where the colossal shadowed shape of {C['dive_siah']['prompt_desc']} "
            f"strides forward. Cloak whips wildly, pebbles scatter, dramatic storm light, 35mm anamorphic lens, zero gore. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S06_02",
        "scene": 6,
        "scene_title_fa": "نبرد نخست",
        "start_sec": 52.5,
        "end_sec": 57.5,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 300303,
        "grade": "battle",
        "transition_out": "cut",
        "camera": "Kinetic handheld wide-to-medium combat shot moving sideways with the violent impact and shockwave dust",
        "characters": ["siyamak", "dive_siah"],
        "prompt": (
            f"Epic non-graphic mythic duel in the wind-lashed rocky mountain pass at dusk. {C['dive_siah']['prompt_desc']} charges aggressively out of "
            f"swirling mist swinging his heavy jagged iron blade downward; {C['siyamak']['prompt_desc']} lunges agilely and parries the titanic strike "
            f"two-handed. A bright shower of hot golden metal sparks explodes cleanly off the clashing steel blades as shockwave dust and ash burst outward "
            f"across the gravel. Readable heroic choreography, kinetic handheld camera whip following the momentum, no blood or gore, 35mm anamorphic lens. "
            f"{STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S06_03",
        "scene": 6,
        "scene_title_fa": "نبرد نخست",
        "start_sec": 57.5,
        "end_sec": 62.0,
        "target_duration_sec": 4.5,
        "gen_duration_sec": 4.5,
        "seed": 300304,
        "grade": "battle",
        "transition_out": "fade",
        "camera": "Dynamic low-angle orbiting handheld camera catching silhouetted weapon clashes in thick swirling dust",
        "characters": ["siyamak", "dive_siah"],
        "prompt": (
            f"Dynamic low-angle orbiting handheld shot circling intense silhouetted combat through thick billowing mountain dust and twilight fog. "
            f"{C['siyamak']['prompt_desc']} twists dodging a sweeping blow while trading fierce colliding strikes with {C['dive_siah']['prompt_desc']}; "
            f"brilliant orange-gold sparks streak through cold slate air on every clash, cloaks whip dramatically, loose stones tumble down the dark slope, "
            f"ending as dust engulfs the silhouettes cleanly without any graphic injury or blood. 28mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S07_01",
        "scene": 7,
        "scene_title_fa": "سوگ",
        "start_sec": 62.0,
        "end_sec": 67.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 200205,
        "grade": "grief",
        "transition_out": "cut",
        "camera": "Somber ground-level slider push drifting slowly across Siyamak's fallen cloak with ash blowing past lens",
        "characters": [],
        "prompt": (
            f"Quiet somber post-battle mountain earth under cold pale ash-blue twilight clouds, completely free of blood or graphic violence. "
            f"Siyamak's dusty tattered charcoal-black fur-trimmed cloak and resting ancient bronze-hilted sword lie half-covered in pale windblown ash "
            f"and small scattered stones. Slow mournful low slider camera glides forward along the cold earth as wind ripples the dark cloak edge "
            f"and delicate pale ash flakes drift lazily past the lens. Muted melancholic palette, 50mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S07_02",
        "scene": 7,
        "scene_title_fa": "سوگ",
        "start_sec": 67.0,
        "end_sec": 72.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 100105,
        "grade": "grief",
        "transition_out": "fade",
        "camera": "Slow tragic wide crane pull-back lifting away from distant kneeling Keyumars in the misty Alborz peaks",
        "characters": ["keyumars"],
        "prompt": (
            f"Expansive tragic wide shot under brooding cold slate-blue sky across desolate windswept Alborz ridge. In the middle distance, "
            f"{C['keyumars']['prompt_desc']} kneels silently in deep grief, head bowed, shoulders moving subtly with breath as his fur cloak "
            f"flutters heavily in freezing gusts. Slow somber crane pull-back camera rises and retreats through drifting translucent ash and low rolling "
            f"clouds, emphasizing vast solitude and sorrow over the silent ancient world. No gore, 28mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S08_01",
        "scene": 8,
        "scene_title_fa": "سوگند هوشنگ",
        "start_sec": 72.0,
        "end_sec": 77.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 400401,
        "grade": "oath",
        "transition_out": "cut",
        "camera": "Steady medium handheld tilt-up rising from Siyamak's sword lifted in Hushang's hand to his resolute eyes",
        "characters": ["hushang", "keyumars"],
        "prompt": (
            f"At dark blue twilight beside kneeling weathered {C['keyumars']['prompt_desc']}, {C['hushang']['prompt_desc']} steps firmly forward, "
            f"bends down, and lifts Siyamak's ancient bronze-hilted Persian sword cleanly from the dusty ground with steady rising resolve. "
            f"Steady camera tilts smoothly upward from his gripping hand brushing dust off the blade to his tear-rimmed yet fiercely determined young face, "
            f"wind tossing his dark hair and his father's tattered cloak behind him. Cold dusk sky with a faint warm glow starting on the distant rock ridge, "
            f"50mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
    {
        "id": "S08_02",
        "scene": 8,
        "scene_title_fa": "سوگند هوشنگ",
        "start_sec": 77.0,
        "end_sec": 82.0,
        "target_duration_sec": 5.0,
        "gen_duration_sec": 5.0,
        "seed": 400402,
        "grade": "oath",
        "transition_out": "fade_black",
        "camera": "Slow heroic 90-degree orbital arc circling Hushang facing the dark horizon as a small watchfire ignites behind him",
        "characters": ["hushang"],
        "prompt": (
            f"Heroic slow orbital camera smoothly circling {C['hushang']['prompt_desc']} standing tall on the craggy Alborz peak holding the "
            f"sword lowered at his side, gazing unwaveringly toward the vast dark stormy horizon where distant peaks hide the enemy. "
            f"Behind him across the rocky ledge, a small warm ancient watchfire flame flares alive and flickers in the rushing night wind, "
            f"sending tiny golden sparks upward and painting a warm amber rim along his cheek and wind-whipped cloak against deep indigo nightfall. "
            f"Powerful quiet determination, 40mm anamorphic lens. {STYLE_ANCHOR}."
        ),
    },
]


def _fmt_srt_time(sec: float) -> str:
    ms_total = max(0, int(round(sec * 1000)))
    h = ms_total // 3_600_000
    m = (ms_total % 3_600_000) // 60_000
    s = (ms_total % 60_000) // 1000
    ms = ms_total % 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_srt(cues: list[dict[str, Any]], path=SRT_PATH) -> None:
    blocks = []
    for idx, cue in enumerate(cues, start=1):
        # Prefix with Right-to-Left Embedding (RLE) + PDF so media players render Persian RTL cleanly
        line = cue["subtitle_text"].strip()
        rtl_line = f"\u202b{line}\u202c"
        blocks.append(f"{idx}\n{_fmt_srt_time(cue['start_sec'])} --> {_fmt_srt_time(cue['end_sec'])}\n{rtl_line}\n")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(blocks), encoding="utf-8")


def write_screenplay() -> None:
    lines = [
        f"# {EPISODE_LABEL_FA} — «{EPISODE_TITLE_FA}»",
        "",
        "> تولید استودیوی **VANGAR** (`VANGAR ORIGINAL`)  ",
        f"> مدت هدف: **۷۵ تا ۹۰ ثانیه** (تایم‌لاین طراحی‌شده: **{PLANNED_DURATION_SEC:.0f} ثانیه** شامل ۸۲ ثانیه تصویر واقعی Text-to-Video + ۶ ثانیه کارت پایانی)  ",
        "> قاب: **16:9** (هدف 1920×1080، حداقل 1280×720) — ۲۴ فریم بر ثانیه  ",
        "> تذکر اقتباس: دیالوگ‌های شخصیت‌ها برای این اقتباس افزوده شده‌اند و نقل مستقیم از شاهنامهٔ فردوسی نیستند. رویدادهای اصلی (پادشاهی نخست کیومرث، کشته‌شدن سیامک به دست دیو سیاه، سوگند خون‌خواهی هوشنگ) بدون تحریف حفظ شده‌اند.",
        "",
        "## کتابچهٔ پیوستگی شخصیت‌ها و فضا",
        "",
        "- **کیومرث** (خانوادهٔ seed: `100100`): نخستین شاه در جهان اسطوره‌ای ایران؛ مردی سالخورده و باوقار با ریش نقره‌ای، ردای پوست گرگ و چرم خام و چهره‌ای آرام و خردمند؛ بدون تاج مدرن یا زره اروپایی.",
        "- **سیامک** (خانوادهٔ seed: `200200`): پسر جوان و دلاور کیومرث؛ زره چرم و پولک مفرغی ایرانی با الهام کهن، شنل زغالی خزدار، شمشیر کهن با قبضهٔ برنزی و اسب کوهستانی تیره.",
        "- **دیو سیاه** (خانوادهٔ seed: `300300`): موجودی عظیم و هراس‌انگیز با پوست تیره و زره آهنین سیاه‌شده، دو شاخ کم‌تعداد و چشمان سرخ کم‌نور؛ جدی و غیرکارتونی.",
        "- **هوشنگ** (خانوادهٔ seed: `400400`): پسر سیامک و نوهٔ کیومرث؛ جوانی سوگوار اما استوار با جامهٔ پشمی تیره و شنل پدر بر دوش.",
        "- **فضا و رنگ**: کوهستان البرز، جنگل مه‌آلود سرد، سپیده‌دم طلایی در برابر تاریکی آبی-زغالی؛ بدون شیء مدرن، بدون متن بی‌معنا یا لوگوی ساختگی، بدون خشونت گرافیکی.",
        "",
        "## صحنه‌ها، نریشن و دیالوگ‌های نهایی",
        "",
        "### صحنهٔ ۱ — سپیده‌دم جهان | ۰ تا ۷ ثانیه (`S01_01`)",
        "- **تصویر**: حرکت هوایی دوربین از آسمان پرستاره بر فراز قله‌های البرز؛ عبور ابرها با باد و نخستین پرتو طلایی خورشید.",
        "- **کارت تدوین آغازین**: `VANGAR ORIGINAL — شاهنامه | قسمت اول` و عنوان «کیومرث، نخستین شاه».",
        "- **نریشن فارسی**: «به نام خداوند جان و خرد، کزین برتر اندیشه برنگذرد.»",
        "",
        "### صحنهٔ ۲ — نخستین شاه | ۷ تا ۱۷ ثانیه (`S02_01`, `S02_02`)",
        "- **تصویر**: کیومرث بر بلندی کوه میان مردمان نخستین ظاهر می‌شود؛ شنل در باد و نور طلایی پشت سر؛ نزدیک‌شدن آرام دوربین.",
        "- **نریشن فارسی**: «آنگاه که جهان هنوز جوان بود، کیومرث بر فراز کوهساران برآمد؛ نخستین شاه و نگهبان مردمان.»",
        "",
        "### صحنهٔ ۳ — پدر و پسر | ۱۷ تا ۲۷ ثانیه (`S03_01`, `S03_02`)",
        "- **تصویر**: سیامک کنار پدر و مردم؛ سپس تاختن سوار بر اسب تیره در گذرگاه کوهستانی با حرکت واقعی شنل، خاک و شاخه‌ها.",
        "- **نریشن فارسی**: «در کنار او، سیامک، فرزند دلیرش، پاسدار مردم شد.»",
        "- **دیالوگ افزودهٔ سیامک**: «تا جان در تن دارم، از مردمان پاسداری می‌کنم.»",
        "",
        "### صحنهٔ ۴ — سایهٔ دیو سیاه | ۲۷ تا ۳۷ ثانیه (`S04_01`, `S04_02`)",
        "- **تصویر**: جنگل سرد و مه‌آلود؛ پیشروی دوربین میان درختان کهن و بیرون آمدن آرام دیو سیاه از مه به سوی روشنایی کم‌جان.",
        "- **نریشن فارسی**: «اما در تاریکی، دیوی سیاه در کمین بود؛ دشمنی که آرامش جهان نوپا را برنمی‌تابید.»",
        "",
        "### صحنهٔ ۵ — انتخاب سیامک | ۳۷ تا ۴۸ ثانیه (`S05_01`, `S05_02`)",
        "- **تصویر**: نمای نزدیک کیومرث و سیامک کنار آتش کم‌سوی شامگاه؛ بستن بند زره و دست پدر بر شانهٔ پسر با حرکت طبیعی چهره و تنفس.",
        "- **دیالوگ افزودهٔ کیومرث**: «فرزندم، خرد را پیشاپیش شمشیرت بگذار.»",
        "- **دیالوگ افزودهٔ سیامک**: «برای آرامش مردم بازمی‌گردم.»",
        "",
        "### صحنهٔ ۶ — نبرد نخست | ۴۸ تا ۶۲ ثانیه (`S06_01`, `S06_02`, `S06_03`)",
        "- **تصویر**: رسیدن سیامک به گذرگاه؛ یورش دیو سیاه و دفاع سیامک با دوربین دستی پویا، جرقهٔ برخورد تیغه‌ها و گردوخاک؛ بدون خشونت گرافیکی.",
        "- **نریشن فارسی**: «در برابر دیو سیاه، سیامک بی‌هراس ایستاد. نبردی سهمگین درگرفت…»",
        "",
        "### صحنهٔ ۷ — سوگ | ۶۲ تا ۷۲ ثانیه (`S07_01`, `S07_02`)",
        "- **تصویر**: پس از نبرد، شنل سیامک روی خاک و سپس کیومرث در دوردست زانوزده در میان باد و خاکستر؛ بدون تصویر گرافیکی از مرگ.",
        "- **نریشن فارسی**: «اما سرنوشت، سخت‌تر از بازوی پهلوان بود. سیامک به دست دیو سیاه جان باخت و اندوه بر جهان نشست.»",
        "",
        "### صحنهٔ ۸ — سوگند هوشنگ | ۷۲ تا ۸۲ ثانیه (`S08_01`, `S08_02`)",
        "- **تصویر**: هوشنگ کنار پدربزرگش می‌ایستد، شمشیر پدر را برمی‌دارد و به افق تاریک چشم می‌دوزد؛ گردش آرام دوربین و روشن شدن شعله‌ای کوچک در پس‌زمینه.",
        "- **دیالوگ افزودهٔ هوشنگ**: «خون پدر بی‌پاسخ نمی‌ماند.»",
        "- **نریشن فارسی**: «و بدین‌سان، هوشنگ برای خون‌خواهی سیامک برخاست.»",
        "",
        "### صحنهٔ ۹ — پایان و امضای برند | ۸۲ تا ۸۸ ثانیه (`S09_ENDCARD` — کارت تدوین)",
        "- **تصویر**: برش به کارت پایانی تاریک و طلایی با لوگوی اصلی VANGAR (از `assets/vangar_profile_logo.png` در صورت وجود).",
        f"- **متن**: «ادامه دارد…» سپس «{NEXT_EPISODE_FA}».",
        "",
        "## امضای برند VANGAR و تدوین",
        "",
        "- لوگوی اصلی در مسیر `assets/vangar_profile_logo.png` حفظ می‌شود و بدون تغییر نسبت تصویر یا رنگ طلایی فقط در تدوین اضافه می‌گردد.",
        "- روی شات‌های داستانی (`۷–۸۲` ثانیه)، نشان کوچک و نیمه‌شفاف `V` در گوشهٔ امن پایین راست قرار می‌گیرد و مزاحم زیرنویس یا چهره‌ها نیست.",
        "- زیرنویس فارسی RTL با فونت **Vazirmatn** (مجوز OFL) و موتور `libass`/HarfBuzz در پایین قاب درج می‌شود.",
        "- موسیقی حماسی و افکت‌های محیطی (باد، طبل، برخورد سلاح‌ها و آتش) به‌صورت داخلی و بدون حق‌نشر ساخته می‌شوند و زیر صدای راوی/شخصیت‌ها داک (duck) می‌شوند.",
        "",
    ]
    SCREENPLAY_PATH.write_text("\n".join(lines), encoding="utf-8")


def build_shotlist(preserve_existing: bool = True) -> dict[str, Any]:
    existing_map: dict[str, dict[str, Any]] = {}
    existing_meta: dict[str, Any] = {}
    if preserve_existing and SHOTLIST_PATH.exists():
        prev = load_json(SHOTLIST_PATH, {}) or {}
        existing_meta = {
            "auto_attempts": int(prev.get("auto_attempts", 0)),
            "last_run_utc": prev.get("last_run_utc"),
            "next_resume_after_utc": prev.get("next_resume_after_utc"),
            "blocked_reason": prev.get("blocked_reason"),
            "quota_reset_hint": prev.get("quota_reset_hint"),
        }
        for s in prev.get("shots", []):
            if isinstance(s, dict) and s.get("id"):
                existing_map[s["id"]] = s

    shots: list[dict[str, Any]] = []
    for spec in SHOT_SPECS:
        prev_s = existing_map.get(spec["id"], {})
        entry = {
            **spec,
            "kind": "text_to_video",
            "negative_prompt": NEGATIVE_PROMPT,
            "width_request": 768,
            "height_request": 448,
            "status": prev_s.get("status", "pending"),
            "attempts": int(prev_s.get("attempts", 0)),
            "provider_space": prev_s.get("provider_space"),
            "provider_api": prev_s.get("provider_api"),
            "clip_file": prev_s.get("clip_file"),
            "clip_sha256": prev_s.get("clip_sha256"),
            "actual_duration_sec": prev_s.get("actual_duration_sec"),
            "actual_width": prev_s.get("actual_width"),
            "actual_height": prev_s.get("actual_height"),
            "motion_mean_diff": prev_s.get("motion_mean_diff"),
            "last_error": prev_s.get("last_error"),
            "updated_at_utc": prev_s.get("updated_at_utc"),
        }
        shots.append(entry)

    total_story = round(sum(s["target_duration_sec"] for s in shots), 3)
    assert abs(total_story - STORY_DURATION_SEC) < 1e-6, f"Expected {STORY_DURATION_SEC}s of shots, got {total_story}s"

    payload: dict[str, Any] = {
        "episode": EPISODE_CODE,
        "title_fa": EPISODE_TITLE_FA,
        "label_fa": EPISODE_LABEL_FA,
        "next_episode_fa": NEXT_EPISODE_FA,
        "planned_story_duration_sec": total_story,
        "planned_end_card_duration_sec": END_CARD_DURATION_SEC,
        "planned_total_duration_sec": round(total_story + END_CARD_DURATION_SEC, 3),
        "story_shot_count": len(shots),
        "target_output_resolution": "1920x1080",
        "min_output_resolution": "1280x720",
        "fps": 24,
        "generated_at_utc": utc_now_iso(),
        "auto_attempts": existing_meta.get("auto_attempts", 0),
        "last_run_utc": existing_meta.get("last_run_utc"),
        "next_resume_after_utc": existing_meta.get("next_resume_after_utc"),
        "blocked_reason": existing_meta.get("blocked_reason"),
        "quota_reset_hint": existing_meta.get("quota_reset_hint"),
        "shots": shots,
        "end_card": {
            "id": "S09_ENDCARD",
            "scene": 9,
            "scene_title_fa": "پایان و امضای برند",
            "kind": "editorial_end_card",
            "start_sec": total_story,
            "end_sec": round(total_story + END_CARD_DURATION_SEC, 3),
            "duration_sec": END_CARD_DURATION_SEC,
            "text_line_1": "ادامه دارد…",
            "text_line_2": NEXT_EPISODE_FA,
            "logo_path": "assets/vangar_profile_logo.png",
        },
        "audio_cues": AUDIO_CUES,
    }
    return payload


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset-status", action="store_true", help="Reset shot statuses to pending")
    args = parser.parse_args()

    ensure_dirs()
    save_json(CHARACTER_BIBLE_PATH, CHARACTER_BIBLE)
    shotlist = build_shotlist(preserve_existing=not args.reset_status)
    save_json(SHOTLIST_PATH, shotlist)
    write_screenplay()
    write_srt(AUDIO_CUES, SRT_PATH)
    print(f"Wrote {CHARACTER_BIBLE_PATH}")
    print(f"Wrote {SHOTLIST_PATH} ({len(shotlist['shots'])} T2V shots, {shotlist['planned_total_duration_sec']}s total)")
    print(f"Wrote {SCREENPLAY_PATH}")
    print(f"Wrote {SRT_PATH} ({len(AUDIO_CUES)} Persian RTL cues)")


if __name__ == "__main__":
    main()
