import datetime as dt
from gromedit.scan import fix_clock, group_days, name_date, parse_header

m, c = parse_header("creation_time : 2019-08-12T16:10:28.000000Z\n Duration: 00:01:09.69, start\n Stream #0:0: Video: hevc (Main), yuv420p, 1920x1080, 59.94 fps\n displaymatrix: rotation of -90.00 degrees")
assert (m["seconds"], m["w"], m["h"], m["fps"], m["audio"]) == (69.69, 1080, 1920, 59.94, False)
assert c == dt.datetime(2019, 8, 12, 16, 10, 28)
assert name_date("20240503_101500.mp4") == dt.datetime(2024, 5, 3, 10, 15) and name_date("GH010540.MP4") is None
it = [dict(name="a", gopro=True, time="2016-01-14T23:30:00", gps_utc="2022-08-11T21:00:00"), dict(name="b", gopro=True, time="2016-01-15T10:00:00"), dict(name="c", gopro=True, time="2016-02-15T10:00:00")]
assert fix_clock(it) == 2401 and it[1]["time"].startswith("2022-08-12")
group_days(it, 3)
assert [(r["part"], r["day"]) for r in it] == [(1, 1), (1, 2), (2, 1)]
print("ok")
