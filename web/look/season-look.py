"""Filmstrips of each option from the settled month pictures (still_m<k>_<mpp>.png of season.mjs --stills).
usage: python3 -I season-look.py DIR mpp[,mpp] [draw_s]
The screen at real time t (s): month k arrives at 2 + 10 (k - 1) s (month 0 is September; k = 1 is October and k = 4 January, the seasons' first months), its plates take `draw_s` s
to draw, then the option's fade runs:
  base  : a version a season (months 1 and 4), 1.5 s fade
  long  : a version a season, 25 s fade
  month : a version a month, 7 s fade
  layer : the season layer as it would look at best (A): the months followed continuously, each over its whole 10 s (no plate drawn for it)
The pictures are blends of the month pictures (the compose blends two versions linearly, per channel, as drawn).
Writes DIR/film_<option>_<mpp>.png (a row of frames every 5 s) and prints the most a pixel changes in a frame (60 a second)."""
import sys, os
import numpy as np
from PIL import Image, ImageDraw

D, views = sys.argv[1], sys.argv[2].split(',')
draw = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
FPS = 60
OPT = {'base': (1.5, [1, 4]), 'long': (25.0, [1, 4]), 'month': (7.0, [1, 2, 3, 4]), 'layer': (10.0, [1, 2, 3, 4], 0.0)}
TIMES = [0, 5, 10, 15, 20, 25, 30, 35, 40]


def load(k, v):
    return np.asarray(Image.open(f'{D}/still_m{k}_{v}.png').convert('RGB')).astype(np.float32)


def at(t, months, fade, ks, lag=None):
    pic = months[0]
    for k in ks:
        start = 2 + 10 * (k - 1) + (draw if lag is None else lag)
        s = min(max((t - start) / fade, 0.0), 1.0)
        pic = pic * (1 - s) + months[k] * s
    return pic


for v in views:
    months = [load(k, v) for k in range(5) if os.path.exists(f'{D}/still_m{k}_{v}.png')]
    if len(months) < 5:
        print(v, 'missing months'); continue
    h, w, _ = months[0].shape
    for name, (fade, ks, *lag) in OPT.items():
        lag = lag[0] if lag else None
        # the most a pixel changes in one frame, of 255, as 8-bit pictures show it
        most, prev = 0, np.round(at(0, months, fade, ks, lag))
        changing = 0
        for f in range(1, 42 * FPS):
            cur = np.round(at(f / FPS, months, fade, ks, lag))
            d = np.abs(cur - prev).max()
            most = max(most, d); changing += d > 0
            prev = cur
        # the most the picture changes within one second (a pop is a large change in a short time): over every
        # start time (tenths of a second), the mean over pixels and the 99th percentile of |pic(t + 1) - pic(t)|
        win_mean, win_p99 = 0.0, 0.0
        for i in range(0, 41 * 10):
            d = np.abs(at(i / 10 + 1, months, fade, ks, lag) - at(i / 10, months, fade, ks, lag)).max(axis=2)
            win_mean, win_p99 = max(win_mean, d.mean()), max(win_p99, np.percentile(d, 99))
        total = sum(np.abs(months[k] - months[k - 1]).mean() for k in ks)
        print(f'{v} m/px {name:6s}: most a pixel changes in a frame {most:.0f}/255; frames with any change {changing} ({changing / FPS:.1f} s); '
              f'mean change over the run {total:.1f}/255; most in 1 s: mean {win_mean:.2f}, p99 {win_p99:.1f}/255')
        strip = Image.new('RGB', (len(TIMES) * (w + 4), h + 18), 'white')
        dr = ImageDraw.Draw(strip)
        for i, t in enumerate(TIMES):
            strip.paste(Image.fromarray(np.clip(np.round(at(t, months, fade, ks, lag)), 0, 255).astype(np.uint8)), (i * (w + 4), 18))
            dr.text((i * (w + 4) + 4, 3), f'{name} t={t}s', fill='black')
        strip.save(f'{D}/film_{name}_{v}.png')
    steps = [np.abs(months[k] - months[k - 1]) for k in range(1, 5)]
    for k, s in enumerate(steps, 1):
        print(f'{v} m/px month {k - 1}->{k}: mean {s.mean():.1f}, p99 {np.percentile(s, 99):.0f}, most {s.max():.0f} /255')
