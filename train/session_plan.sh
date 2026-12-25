#!/bin/bash
# 시험 전체를 읽는 모델(session_train.py)의 학습 순서. 고른 단계의 작업 파일을 train/out/jobs/ 에 만들고
# 실행기(run_jobs.sh)와 절전 방지(keep_awake.py)를 창 없이 띄운다.
#   bash train/session_plan.sh --dry 1 2   작업 내용만 보여 준다 (아무것도 시작하지 않음)
#   bash train/session_plan.sh 1 2         1단계와 2단계를 차례로 시작
# 단계와 걸리는 시간 (RTX 5060 Laptop, 100W 충전기)
#   0  실행기 점검 (학습 없음)
#   1  ModernBERT 로 시험 전체 읽기                       약 1시간 25분
#   2  1번을 4묶음으로 학습해 지금 최고 모델(화자 모델)에 넣기  약 4시간 30분
#   3  같은 방식을 Qwen3 1.7B LoRA 로                     약 3~4시간
#   4  시드를 바꾸고 사람 받아쓰기를 섞어 1번을 두 번 더       약 2시간 50분
#   5  val 에서 비교                                     1분
cd "$(dirname "$0")/.." || exit 1
J=train/out/jobs
mkdir -p $J
DRY=
[ "$1" = --dry ] && { DRY=1; shift; }
job() { if [ -n "$DRY" ]; then echo "[$1]"; echo "  $2"; else echo "$2" > "$J/$1.sh"; fi; }
IN='--data "D:/Desktop/OPIC/정리" --asr train/out/asr.csv --frozen train/out/frozen'
S="\$PY train/session_train.py $IN"
f4() { echo "$1_f0 $1_f1 $1_f2 $1_f3"; }
for s in "$@"; do
  case $s in
    0) job 00_check 'nvidia-smi -L; sleep 8' ;;
    1) job 10_session_mb "$S --run session_mb" ;;
    2) for k in 0 1 2 3; do job 2${k}_session_mb_f$k "$S --run session_mb_f$k --folds 4 --fold $k"; done
       job 25_speaker_session "\$PY train/speaker_train.py $IN --rater-bias 0.1 --oof $(f4 text) --oof2 $(f4 mbert) --oof3 $(f4 session_mb) --fit-base --run speaker_session" ;;
    3) job 30_session_q17 "$S --run session_q17 --base Qwen/Qwen3-1.7B-Base --lora 16 --grad-ckpt --lr 1e-4 --epochs 3 --max-tokens 4500" ;;
    4) for k in 43 44; do job ${k}_session_mb_s$k "$S --run session_mb_s$k --seed $k --mix-human 0.3"; done ;;
    5) job 90_compare 'A=; for r in session_mb speaker_session session_q17 session_mb_s43 session_mb_s44; do [ -f train/out/$r/val_predictions.csv ] && A="$A $r"; done; $PY train/compare_val.py --base speaker_both --add $A' ;;
    *) echo "모르는 단계: $s"; exit 1 ;;
  esac
done
[ -n "$DRY" ] && exit
n=$(powershell -NoProfile -Command '@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "bash.exe" -and $_.CommandLine -match "run_jobs" }).Count' | tr -d '\r')
[ "$n" -gt 0 ] && { echo "실행기가 이미 돌고 있어서 작업만 추가했습니다."; exit; }
[ -s train/out/jobs.log ] && mv train/out/jobs.log "train/out/jobs_$(date +%m%d_%H%M%S).log"
: > train/out/jobs.log
powershell -NoProfile -Command '$r = (Get-Location).Path; $a = Start-Process "C:\Program Files\Git\bin\bash.exe" -ArgumentList "-c `"bash train/run_jobs.sh >> train/out/jobs.log 2>&1`"" -WorkingDirectory $r -WindowStyle Hidden -PassThru; $b = Start-Process "$r\..\.venv-train\Scripts\python.exe" -ArgumentList "train/keep_awake.py train/out/jobs.log JOBS_DONE" -WorkingDirectory $r -WindowStyle Hidden -PassThru; "실행기 PID $($a.Id), 절전 방지 PID $($b.Id)"; Start-Sleep 3; powercfg /requests | Select-String "python"'
