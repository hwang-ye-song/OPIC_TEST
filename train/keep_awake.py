"""학습 대기열이 끝날 때까지 Windows 절전(모던 스탠바이 포함)을 막는다. 화면은 꺼져도 된다.

python train/keep_awake.py train/out/queue_X.log QUEUE_X   # 로그에 QUEUE_X 가 나오면 끝
train/out/stop_awake 파일을 만들어도 끝난다.
"""
import ctypes
import os
import sys
import time

log, mark = sys.argv[1], sys.argv[2]
stop = os.path.join(os.path.dirname(log), "stop_awake")
k = ctypes.windll.kernel32
while not os.path.exists(stop):
    if not k.SetThreadExecutionState(0x80000000 | 0x00000001):  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
        print("SetThreadExecutionState 실패", flush=True)
    if os.path.exists(log) and mark in open(log, encoding="utf-8", errors="ignore").read():
        break
    time.sleep(30)
