# Gemini 채점 기준선 측정

AI Hub "한국인의 주제적응형 영어말하기 평가데이터"의 전문가 점수를 정답으로 놓고,
지금 웹앱이 쓰는 채점 프롬프트(`src/prompts.js`)와 스키마(`src/grader.js`) 그대로 Gemini가 얼마나 맞히는지 잽니다.
나중에 파인튜닝 모델을 만들면 **같은 표본**으로 비교할 수 있게 표본을 파일로 고정해 둡니다.

## 준비

1. Node.js 22 이상, 이 저장소를 받은 폴더에서 실행
2. `.env.example`을 `.env`로 복사하고 `GEMINI_API_KEY` 입력 ([Google AI Studio](https://aistudio.google.com/apikey)).
   내 키가 여러 개면 `GEMINI_API_KEYS=키1,키2`로 보조 키를 등록해 두면, 한 키의 크레딧이 떨어지거나(402) 키가 막혀도 다음 키로 이어서 채점해요. 한도 초과(429) 때는 넘어가지 않아요
3. `.env`에 데이터 폴더도 넣어 두면 `--data`를 생략할 수 있어요: `OPIC_DATA_DIR=D:\Desktop\OPIC\정리`

## 실행 (PowerShell)

```powershell
# 1) 표본 뽑기: 검증(val) 세트에서 등급마다 50문항씩 250문항, 1번 자기소개 제외
node --env-file=.env eval/baseline.mjs sample --data "D:\Desktop\OPIC\정리"

# 2) 채점: 분당 5회로 천천히 보냄. 하루 한도에 걸리면 저장하고 멈춤 → 다음 날 같은 명령 다시 실행
node --env-file=.env eval/baseline.mjs run --data "D:\Desktop\OPIC\정리"

# 3) 결과 보기 (중간에 봐도 됨) → eval/out/report.md
node --env-file=.env eval/baseline.mjs report
```

처음엔 `run --limit 3`으로 몇 개만 돌려 키와 경로가 맞는지 확인하는 걸 추천해요.
키 없이 흐름만 보려면 `$env:GEMINI_MOCK=1`을 켜고 실행하면 가짜 채점으로 끝까지 돌아요.

### 옵션

| 옵션 | 설명 | 기본값 |
|---|---|---|
| `--mode item` / `speaker` | 문항 단위, 또는 화자 15문항 + 종합 판정(실제 서비스와 같은 방식) | `item` |
| `--per-grade N` | 등급별 문항 수(item) 또는 화자 수(speaker) | 50 / 4 |
| `--split val` / `train` / `all` | 데이터 구분. 파인튜닝은 train으로 학습하고 val로 비교하는 게 공정해서 기본은 val | `val` |
| `--seed` | 같은 시드면 같은 표본 | 42 |
| `--rpm` | 분당 요청 수 상한 | 5 |
| `--rpd` | 하루 요청 수 상한 (0이면 Google이 막을 때까지) | 0 |
| `--limit N` | 이번 실행에서 N개만 | 0 |
| `--retry-errors` | 실패한 문항만 다시 | |
| `--out` | 결과 폴더 | `eval/out` |

speaker 모드 표본은 `--out eval/out-speaker`처럼 폴더를 따로 쓰세요. 화자 1명당 16회 호출(문항 15 + 종합 1)이라 4명×5등급이면 320회예요.

## 다른 모델과 비교하기

같은 250문항을 다른 모델(웹 채팅 등)로 직접 채점해 보고 같은 지표로 비교할 수 있어요.

```powershell
node --env-file=.env eval/baseline.mjs export --export-dir "D:\Desktop\OPIC\astra_채점"   # audio, prompt.md, items.csv, results.csv
# results.csv 의 각 줄(id)에 점수 6개와 estimated_level(NL~AL)을 채운 뒤
node --env-file=.env eval/baseline.mjs report --from-csv "D:\Desktop\OPIC\astra_채점\results.csv" --name astra   # → eval/out/report-astra.md
```

- `prompt.md`: Gemini에 보내는 것과 같은 시스템 지시문과 문항별 메시지 양식
- `audio\`: 번호만 붙인 음성 복사본(001.wav ~). 원본 경로와 파일 이름에 전문가 등급이 들어 있어서, 채점 모델에는 이 파일을 올려야 해요
- `items.csv`: 번호, 음성 경로, 질문, 길이. 등급을 번갈아 섞어 둬서 앞에서부터 일부만 해도 등급이 고르게 돼요
- `results.csv`: 빈 결과 양식 (id, 점수 6개, estimated_level). 일부만 채워도 채운 문항만으로 리포트가 나와요
- 정답 대응표 `eval/out/answer_key_do_not_share.csv`는 내보낸 폴더 밖에 따로 둬요. 채점 모델(에이전트 IDE 등)에는 `--export-dir`로 만든 폴더만 열어 주세요
- 다섯 개 묶음마다 등급이 하나씩 들어가지만 묶음 안 순서는 섞여 있어요

## 무료 등급으로 돌리기

- 무료 한도(분당·하루 요청 수)는 모델과 프로젝트마다 다르고 문서에 숫자를 고정해 두지 않아요. [AI Studio 사용량 페이지](https://aistudio.google.com/rate-limit)에서 내 한도를 보고 `--rpm`, `--rpd`를 맞추세요. ([Rate limits 문서](https://ai.google.dev/gemini-api/docs/rate-limits))
- 하루 한도는 **태평양 시간 자정**(한국 시간 오후 5시, 서머타임 기간엔 오후 4시)에 초기화돼요. 스크립트가 멈출 때 다음 초기화 시각을 알려 줘요.
- 분당 한도(429)는 Google이 알려 준 시간만큼 기다렸다 다시 보내고, 하루 한도에 걸리면 진행 상황을 저장하고 끝내요. 끝난 문항은 다시 보내지 않아요.
- **무료 등급에 보낸 입력은 Google이 제품 개선(학습)에 쓸 수 있어요** ([가격 문서](https://ai.google.dev/gemini-api/docs/pricing)). 이번에 보내는 건 AI Hub 화자들의 음성이에요. AI Hub 이용약관이 제3자 제공이나 국외 반출을 어떻게 정하는지 먼저 확인하세요. 유료 등급은 학습에 쓰지 않아요.

## 결과 읽기

- **QWK**(2차 가중 카파): 등급처럼 순서가 있는 판정의 일치도. 0.6 이상이면 쓸 만, 0.8 이상이면 사람 채점자 수준
- **정확 일치 / ±1 일치 / MAE / 치우침**: 5단계 기준. 치우침이 +면 Gemini가 후하게 줌
- **항목 점수**: 전문가 4개 항목(Task Completion, Delivery, Accuracy, Appropriateness)과 우리 6개 항목을 묶어 Pearson·MAE 비교.
  "사람 기준선 MAE"는 전문가 한 명이 두 명 평균과 얼마나 다른지(= 두 채점자 차이의 절반)예요
- 등급 대응(AI Hub → OPIc): IG≈NL~NH, TL≈IL, TM≈IM, TH≈IH, NA≈AL. 공식 대응이 아니라 추정이라 순서만 보는 Spearman도 같이 냅니다
- 문항 단위 비교의 정답은 화자 전체 등급이라 문항마다 편차가 있어요. 실제 서비스 정확도는 speaker 모드가 더 가까워요

## 파일

```
eval/baseline.mjs     sample / run / report 명령
eval/lib.mjs          CSV, 표본 추출, QWK 등 지표 (test/eval.test.js 에서 검사)
eval/out/             sample.csv(고정 표본) · results.jsonl(원본 응답) · state.json(오늘 사용량) · report.md
```

`eval/out/`은 git에 올라가지 않아요 (음성 받아쓰기가 들어 있음).
