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
