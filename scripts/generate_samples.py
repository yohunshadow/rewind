#!/usr/bin/env python3
"""Render original synthetic phone-style clips of three classroom experiments.

All footage is generated here. Nothing is downloaded. Ground-truth physics is
written next to each clip so extraction can be scored.
"""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "samples"
TRUTH = ROOT / "scripts" / "ground_truth"
W, H = 960, 540
FPS = 30
G = 9.81

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
]


def font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def encode(frames: list[Image.Image], dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{W}x{H}",
        "-r",
        str(FPS),
        "-i",
        "-",
        "-an",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        str(dest),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    for frame in frames:
        proc.stdin.write(frame.convert("RGB").tobytes())
    proc.stdin.close()
    err = proc.stderr.read() if proc.stderr else b""
    code = proc.wait()
    if code != 0:
        raise RuntimeError(err.decode("utf-8", "replace"))


def backdrop(seed: int) -> Image.Image:
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:H, 0:W]
    wall = np.zeros((H, W, 3), dtype=np.float32)
    wall[..., 0] = 214 + 8 * np.sin(xx / 90)
    wall[..., 1] = 208 + 6 * np.cos(yy / 70)
    wall[..., 2] = 196
    noise = rng.normal(0, 3.2, wall.shape)
    wall = np.clip(wall + noise, 0, 255)
    img = Image.fromarray(wall.astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img)
    # table
    draw.rectangle([0, 430, W, H], fill=(92, 64, 42))
    draw.rectangle([0, 424, W, 434], fill=(120, 86, 56))
    # faint grain
    return img.filter(ImageFilter.SMOOTH)


def draw_ruler(draw: ImageDraw.ImageDraw, x: int, y: int, px_per_m: float, meters: float = 0.5) -> None:
    length = int(meters * px_per_m)
    draw.rounded_rectangle([x, y, x + length, y + 34], radius=3, fill=(236, 214, 92), outline=(40, 32, 16), width=2)
    ticks = int(round(meters * 10))
    for i in range(ticks + 1):
        tx = x + int(i / 10 * px_per_m)
        h = 18 if i % 5 == 0 else 11
        draw.line([(tx, y), (tx, y + h)], fill=(30, 24, 12), width=2 if i % 5 == 0 else 1)
    label = f"{meters:g} m"
    draw.text((x + 4, y - 18), label, fill=(20, 16, 10), font=font(16))
    draw.text((x + max(4, length - 48), y + 16), label, fill=(20, 16, 10), font=font(14))


def ball(draw: ImageDraw.ImageDraw, x: float, y: float, r: int = 16) -> None:
    draw.ellipse([x - r, y - r, x + r, y + r], fill=(232, 78, 42), outline=(90, 24, 12), width=2)
    draw.ellipse([x - r * 0.45, y - r * 0.55, x - r * 0.05, y - r * 0.15], fill=(255, 186, 150))


def save_truth(name: str, payload: dict) -> None:
    TRUTH.mkdir(parents=True, exist_ok=True)
    (TRUTH / f"{name}.json").write_text(json.dumps(payload, indent=2))


def render_projectile(name: str, speed: float, angle_deg: float, duration: float = 5.0) -> None:
    px_per_m = 118.0
    origin = (110.0, 400.0)  # launch point, image y down
    angle = math.radians(angle_deg)
    vx = speed * math.cos(angle)
    vy = speed * math.sin(angle)
    frames: list[Image.Image] = []
    samples = []
    n = int(duration * FPS)
    base = backdrop(11)
    for i in range(n):
        t = i / FPS
        x_m = vx * t
        y_m = vy * t - 0.5 * G * t * t
        # stop drawing after landing
        landed = y_m < 0 and t > 0.05
        if landed:
            # time of flight
            t_land = (vy + math.sqrt(vy * vy)) / G
            x_m = vx * t_land
            y_m = 0
        px = origin[0] + x_m * px_per_m
        py = origin[1] - y_m * px_per_m
        img = base.copy()
        draw = ImageDraw.Draw(img)
        draw_ruler(draw, 40, 448, px_per_m, 1.0)
        draw.text((36, 28), "SIDE VIEW  ·  camera still", fill=(50, 42, 34), font=font(16))
        draw.ellipse([origin[0] - 6, origin[1] - 6, origin[0] + 6, origin[1] + 6], fill=(30, 30, 30))
        if 0 <= px <= W and 0 <= py <= H:
            ball(draw, px, py)
        frames.append(img)
        samples.append({"t": round(t, 4), "x": round(px / W, 5), "y": round(py / H, 5), "x_m": round(x_m, 4), "y_m": round(max(y_m, 0), 4)})
    encode(frames, OUT / f"{name}.mp4")
    t_land = 2 * vy / G
    save_truth(
        name,
        {
            "type": "projectile",
            "duration_s": duration,
            "fps": FPS,
            "width": W,
            "height": H,
            "px_per_m": px_per_m,
            "ruler_m": 1.0,
            "launch_speed_m_s": speed,
            "launch_angle_deg": angle_deg,
            "range_m": vx * t_land,
            "flight_time_s": t_land,
            "samples": samples[::3],
        },
    )


def render_ramp(name: str, angle_deg: float, mu: float, duration: float = 5.0) -> None:
    px_per_m = 320.0
    angle = math.radians(angle_deg)
    # ramp from top-leftish down to the right
    top = (120.0, 150.0)
    length_m = 1.05
    length_px = length_m * px_per_m
    bottom = (top[0] + length_px * math.cos(angle), top[1] + length_px * math.sin(angle))
    accel = G * (math.sin(angle) - mu * math.cos(angle))
    frames = []
    samples = []
    n = int(duration * FPS)
    base = backdrop(22)
    for i in range(n):
        t = i / FPS
        s = 0.5 * accel * t * t
        if s > length_m:
            s = length_m
        px = top[0] + s * px_per_m * math.cos(angle)
        py = top[1] + s * px_per_m * math.sin(angle)
        img = base.copy()
        draw = ImageDraw.Draw(img)
        # ramp board
        nx, ny = -math.sin(angle), math.cos(angle)
        thick = 18
        poly = [
            (top[0] + nx * 4, top[1] + ny * 4),
            (bottom[0] + nx * 4, bottom[1] + ny * 4),
            (bottom[0] - nx * thick, bottom[1] - ny * thick),
            (top[0] - nx * thick, top[1] - ny * thick),
        ]
        draw.polygon(poly, fill=(168, 122, 74), outline=(70, 46, 24))
        draw_ruler(draw, 40, 448, px_per_m, 0.6)
        draw.text((36, 28), "SIDE VIEW  ·  camera still", fill=(50, 42, 34), font=font(16))
        # block
        bw, bh = 34, 22
        # sit on the ramp surface
        cx = px - nx * (bh / 2 + 2)
        cy = py - ny * (bh / 2 + 2)
        draw.rounded_rectangle([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], radius=3, fill=(232, 78, 42), outline=(90, 24, 12), width=2)
        frames.append(img)
        samples.append({"t": round(t, 4), "x": round(cx / W, 5), "y": round(cy / H, 5), "s_m": round(s, 4)})
    encode(frames, OUT / f"{name}.mp4")
    save_truth(
        name,
        {
            "type": "ramp",
            "duration_s": duration,
            "fps": FPS,
            "width": W,
            "height": H,
            "px_per_m": px_per_m,
            "ruler_m": 0.6,
            "incline_angle_deg": angle_deg,
            "friction_mu": mu,
            "accel_m_s2": accel,
            "ramp_length_m": length_m,
            "samples": samples[::3],
        },
    )


def render_pendulum(name: str, length_m: float, theta0_deg: float, damping: float, duration: float = 6.0) -> None:
    px_per_m = 340.0
    pivot = (480.0, 70.0)
    length_px = length_m * px_per_m
    omega = math.sqrt(G / length_m)
    frames = []
    samples = []
    n = int(duration * FPS)
    base = backdrop(33)
    for i in range(n):
        t = i / FPS
        theta = math.radians(theta0_deg) * math.exp(-damping * t) * math.cos(omega * t)
        px = pivot[0] + length_px * math.sin(theta)
        py = pivot[1] + length_px * math.cos(theta)
        img = base.copy()
        draw = ImageDraw.Draw(img)
        # stand
        draw.rectangle([pivot[0] - 8, 40, pivot[0] + 8, pivot[1]], fill=(60, 52, 44))
        draw.ellipse([pivot[0] - 10, pivot[1] - 10, pivot[0] + 10, pivot[1] + 10], fill=(30, 28, 26))
        draw.line([pivot, (px, py)], fill=(40, 36, 32), width=3)
        draw_ruler(draw, 40, 448, px_per_m, 0.5)
        draw.text((36, 28), "SIDE VIEW  ·  camera still", fill=(50, 42, 34), font=font(16))
        ball(draw, px, py, 18)
        frames.append(img)
        samples.append(
            {
                "t": round(t, 4),
                "x": round(px / W, 5),
                "y": round(py / H, 5),
                "theta_deg": round(math.degrees(theta), 3),
            }
        )
    encode(frames, OUT / f"{name}.mp4")
    save_truth(
        name,
        {
            "type": "pendulum",
            "duration_s": duration,
            "fps": FPS,
            "width": W,
            "height": H,
            "px_per_m": px_per_m,
            "ruler_m": 0.5,
            "length_m": length_m,
            "initial_angle_deg": theta0_deg,
            "damping": damping,
            "period_s": 2 * math.pi / omega,
            "samples": samples[::3],
        },
    )


def render_unusable() -> None:
    """A shaky, top-down, motion-blurred clip that should trigger a retake hint."""
    rng = np.random.default_rng(7)
    frames = []
    n = int(4.0 * FPS)
    for i in range(n):
        img = backdrop(44).rotate(rng.uniform(-8, 8), fillcolor=(200, 196, 188))
        draw = ImageDraw.Draw(img)
        x = 200 + i * 9 + rng.normal(0, 18)
        y = 180 + rng.normal(0, 22)
        ball(draw, x, y)
        img = img.filter(ImageFilter.GaussianBlur(radius=2.4))
        frames.append(img)
    encode(frames, OUT / "unusable-shaky.mp4")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    render_projectile("projectile", speed=6.4, angle_deg=58, duration=4.5)
    render_projectile("projectile-verify", speed=5.2, angle_deg=50, duration=4.5)
    render_ramp("ramp", angle_deg=28, mu=0.12)
    render_ramp("ramp-verify", angle_deg=36, mu=0.10)
    render_pendulum("pendulum", length_m=0.72, theta0_deg=26, damping=0.08)
    render_pendulum("pendulum-verify", length_m=0.52, theta0_deg=22, damping=0.06)
    render_unusable()
    print("wrote clips to", OUT)


if __name__ == "__main__":
    main()
