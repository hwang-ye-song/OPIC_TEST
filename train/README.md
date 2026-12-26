# 음성 채점 모델 학습 (wav2vec2)

AI Hub 71418 음성으로 `facebook/wav2vec2-base`를 파인튜닝해 전문가 점수 4개
(Task_Completion, Delivery, Accuracy, Appropriateness, 1~5점)를 예측합니다.

## 준비

```powershell
python -m venv ..\.venv-train
..\.venv-train\Scripts\python.exe -m pip install torch==2.14.1 --index-url https://download.pytorch.org/whl/cu130
..\.venv-train\Scripts\python.exe -m pip install -r train/requirements.txt
```

## 실행

```powershell
$py = "..\.venv-train\Scripts\python.exe"; $data = "D:\Desktop\OPIC\정리"
& $py train/make_split.py --data $data --gemini-sample ..\OPIC_TEST\eval\out\sample.csv
& $py train/train.py --data $data --run pilot --limit-train 1000 --limit-val 200 --epochs 3
& $py train/train.py --data $data --run full --epochs 8          # 멈췄으면 같은 명령에 --resume
& $py train/evaluate.py --data $data --run full                  # 테스트셋 리포트
& $py -m unittest discover -s train -p "test_*.py"
```

## 분할

| split | 출처 | 화자 | 문항 |
|---|---|---|---|
| train | 공식 train 화자의 90% | 1,885 | 27,681 |
| val | 공식 train 화자의 10% (등급 비율 유지) | 211 | 3,097 |
| test | 공식 val 화자 전체 | 238 | 3,557 |

한 화자는 한 split에만 들어갑니다. Gemini 기준선 250문항은 모두 test에 있습니다. 0.5초 미만 음성 48개는 뺍니다.

## 방식

- 학습은 음성마다 에폭별로 무작위 30초, 평가는 고르게 뽑은 최대 3곳의 예측 평균
- fp16, 배치 4 × accumulation 4, CNN 특징 추출기는 고정
- val 평균 QWK가 가장 높은 에폭을 `best.pt`로 저장하고, `last.pt`는 300 업데이트마다 저장
- 모델은 음성 길이와 질문 내용을 보지 않으므로 Task_Completion은 간접적으로만 예측
- 결과는 `train/out/`에 저장되며 AI Hub 데이터가 들어 있어 커밋하지 않음

## 시험 실행 (RTX 5060 Laptop 8GB, 음성 1,000개 × 3에폭)

- 배치당 0.512초, 학습 중 GPU 메모리 최대 할당 3.3GiB
- val 전체 3,097문항(에폭 2 모델): 평균 QWK 0.683, MAE 0.592

## 목표 (val 기준)

| | 문항 점수 평균 QWK | 근거 |
|---|---|---|
| 시험 실행 | 0.683 | 음성 1,000개 |
| 1차 목표 | 0.70 이상 | 자동 채점에서 흔히 쓰는 기준 |
| 2차 목표 | 0.81 이상 | 이 데이터의 전문가 두 명 사이 일치도 (val 0.810, 전체 0.809) |

사람 일치도는 원본 라벨의 rater1, rater2로 계산합니다. 두 점수의 차이가 거의 모두 1점 이하입니다.

```powershell
& $py train/rater_agreement.py --labels <TL.zip> <VL.zip> --run pilot
```

## 결과 (테스트셋 3,557문항, 평균 QWK)

| 모델 | val | test |
|---|---|---|
| wav2vec2-base (3에폭) | 0.738 | 0.725 |
| WavLM-base-plus (2에폭, `--grad-ckpt`) | 0.758 | 0.741 |
| 텍스트: roberta-base, 질문 + Whisper 받아쓰기 (`text_train.py --asr`) | 0.757 | 0.726 |
| 텍스트: roberta-large, 같은 입력 | 0.756 | 0.716 |
| 위 네 모델을 합침 + 같은 화자의 다른 문항 (`fuse.py --speaker`) | 0.789 | **0.775** |
| 화자 단위 모델: 문항 모델 2종 + 답변 전체 음성 + 채점자 치우침 (`speaker_train.py`) | 0.798 | **0.778** |
| 참고: 전문가 두 명끼리 | 0.810 | 0.789 |

- 합친 모델과 전문가 한 명의 일치도는 test 0.73으로, 전문가끼리(0.79)보다 아직 낮습니다.
- 화자 등급(1번 제외 문항 평균 점수로 환산): 정확히 맞힌 비율 val 211명 78.2%, test 238명 72.7%. 한 등급 이내 val 99.1%, test 100%. 전문가 점수로 같은 환산을 하면 val 96.2%, test 97.5%.
- 사람이 받아쓴 글 대신 Whisper 글을 넣어도 합친 점수는 같았습니다 (0.772).
- 실행 순서: `transcribe.py`(전체 약 5시간 40분) → `text_train.py --asr` → `evaluate.py --set val/test` → `fuse.py`.

## 시험 전체를 한 번에 읽는 모델 (1·3단계 완료, 채택하지 않음)

화자 단위 모델과 합치면 val QWK 가 ModernBERT +0.001, Qwen3 +0.003 이었지만 test 는 0.778 → 0.777 로 오르지 않아 화자 단위 모델을 그대로 씁니다. 2·4단계는 돌리지 않았습니다.

한 사람의 질문 15개, 답변 15개, 답변 음성을 한 번에 읽고 서로 비교하면서 채점합니다 (`session_train.py`).

```bash
bash train/session_plan.sh --dry 1 2 3 4 5   # 작업 내용만 보기 (시작하지 않음)
bash train/session_plan.sh 1                 # 1단계 시작. 창 없이 돌고 절전 방지도 함께 켜짐
```

| 단계 | 내용 | 예상 시간 |
|---|---|---|
| 1 | ModernBERT-base, 8에폭 | 1시간 25분 (화자당 0.31초 실측) |
| 2 | 1번을 화자 기준 4묶음으로 학습해 화자 단위 모델에 세 번째 입력으로 넣기 | 4시간 30분 |
| 3 | Qwen3-1.7B LoRA, 3에폭 | 3시간 30분 (추정) |
| 4 | 1번을 시드를 바꾸고 사람 받아쓰기를 30% 섞어 두 번 더 | 2시간 50분 |
| 5 | val 에서 비교 (`compare_val.py`) | 1분 |

- 진행 기록은 `train/out/jobs.log`에 남고, 꺼지면 같은 명령으로 마지막으로 끝난 에폭 다음부터 잇습니다.
- 고르는 일은 val 로만 합니다. test 예측은 저장만 하고, 마지막에 `fuse.py`로 한 번 잽니다.
- `labels_extra.py`는 라벨 zip 에서 안 쓰던 항목(사람 받아쓰기, 단어 시각, 채점자, 질문 유형, 음향·어휘·구문 특징)을 `labels_extra.pkl`로 모읍니다.

## 앱에서 쓰기

앱은 화자 단위 모델(`speaker_both_final`)로 채점합니다. 모델은 이렇게 만들었습니다. `raters.pkl`은 라벨 zip 에서 뽑은 채점자별 점수입니다.

```bash
D="D:/Desktop/OPIC/정리"
for f in 0 1 2 3; do
  python train/text_train.py --data $D --run text_f$f --asr train/out/asr.csv --epochs 4 --folds 4 --fold $f
  python train/text_train.py --data $D --run mbert_f$f --asr train/out/asr.csv --base answerdotai/ModernBERT-base --batch 8 --lr 5e-5 --epochs 4 --folds 4 --fold $f
done
python train/extract_frozen.py --data $D --out train/out/frozen --chunks 4
python train/speaker_train.py --data $D --asr train/out/asr.csv --frozen train/out/frozen --rater-bias 0.1 \
  --oof text_f0 text_f1 text_f2 text_f3 --oof2 mbert_f0 mbert_f1 mbert_f2 mbert_f3 --run speaker_both_final --test
python train/serve.py
python train/check_serve.py --data $D   # 다른 창에서: 켜 둔 서버가 학습 때와 같은 점수를 내는지 확인
```

| 테스트셋 | 등급 정확도 | MAE | QWK |
|---|---|---|---|
| 예전 앱 모델 (음성 2개 + 텍스트 2개 합치기) | 72.7% | 0.510 | 0.775 |
| 지금 앱 모델 (화자 단위) | 77.7% | 0.495 | 0.773 |

- 위 표의 0.778은 val 에서 맞춘 보정을 거친 QWK 입니다. 보정하면 MAE 와 등급 정확도가 나빠져서 앱은 보정하지 않은 점수를 씁니다.
- 문항마다 `/score`가 답변 하나를 숫자 644개(`raw`)로 줄여 돌려주고, 시험이 끝나면 `/summary`가 `raw`를 모두 함께 읽습니다. 서버는 답변을 저장하지 않습니다.
- 답변이 몇 개뿐이어도 채점됩니다. val QWK 는 답변 1개만 볼 때 0.784, 3개 0.793, 전체 0.797 입니다.
- 서버 점수와 저장된 val 예측의 차이는 화자 4명 60문항에서 최대 0.023점이었습니다.
- 30초보다 짧은 녹음은 WavLM 에 30초까지 0으로 채워 넣습니다. 학습 재료를 뽑을 때와 같게 하려는 것으로, 채우지 않으면 group norm 통계가 달라집니다.
