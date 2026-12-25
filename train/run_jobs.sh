#!/bin/bash
# train/out/jobs/*.sh 를 이름순으로 하나씩 실행한다. 도는 중에 새 작업 파일을 넣어도 된다.
# 실패하면 한 번 더 해 보고, 끝난 작업은 .done, 두 번 실패한 작업은 .fail 로 이름을 바꾼다.
cd "$(dirname "$0")/.." || exit 1
export PYTHONUTF8=1 HF_HUB_OFFLINE=1 PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
export PY=../.venv-train/Scripts/python.exe
while :; do
  j=$(ls train/out/jobs/*.sh 2>/dev/null | head -1)
  [ -z "$j" ] && break
  end=fail
  for t in 1 2; do
    echo "=== $(date '+%F %T') 시작 $j ($t번째)"
    if bash "$j"; then end=done; break; fi
    echo "=== $(date '+%F %T') 실패 $j"
  done
  mv "$j" "${j%.sh}.$end"
done
echo "$(date '+%F %T') JOBS_DONE"
