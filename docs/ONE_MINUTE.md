# VANGAR — one-minute editorial cut

A 60-second 720p24 2.5D motion cut, not text-to-video: 22 rapid edits from the existing moving AI key plates (some reused), a new Persian single-voice narration, music, Persian subtitles, and an end signature using the supplied original VANGAR logo. Existing coverage plates remain temporary. This is a separate cut; the longer film is unchanged.

## Rebuild

Install the dependencies described in `CINEMATIC_2_5D.md`. First run `python scripts/build_cinematic_film.py` to create the shot cache and score, then `python scripts/build_one_minute.py`. The output is `output/VANGAR_Shahnameh_E01_60s_720p.mp4` and the companion SRT `output/VANGAR_E01_60s.srt`. The pre-rendered short voice take and logo are versioned in the repository; no TTS key or GPU is required for rebuilding.
