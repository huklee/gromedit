"""Where things are. Every other file takes the folder of the repository and ffmpeg from here."""
from pathlib import Path
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parent.parent
FF = imageio_ffmpeg.get_ffmpeg_exe()
