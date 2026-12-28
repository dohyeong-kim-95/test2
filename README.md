# Speeduino 2D 변수 쌍 추적기

오픈소스 엔진 제어 펌웨어 [Speeduino](https://github.com/speeduino/speeduino)의 소스 코드에서 **어떤 배열끼리 하나의 2D 표로 묶이는지**(축과 값)를 찾아 JSON으로 정리한다.

표를 묶는 문법은 펌웨어 버전마다 다르다. 그래서 고정된 추출 도구가 먼저 찾고, 도구가 모르는 문법이면 LLM 에이전트(Claude Haiku)가 코드를 직접 읽는다. 에이전트는 정답지를 볼 수 없는 샌드박스에서 실행하고, 결과는 스크립트로 채점한다.

```json
{ "name": "WUETable", "axis": "configPage4.wueBins", "value": "configPage2.wueValues", "length": 10 }
```

## 결과

합격은 이름, 축, 값이 정답지와 모두 같을 때뿐이다. 커밋마다 3번씩 실행했고 첫 결과가 공식이다.

| 시험 | 커밋 | 쌍 | v1 | v2 |
|---|---|---|---|---|
| T1 | `ae4587c` (2025-09) | 33 | 개발용 | 개발용, 3/3 합격 |
| T2 | `ac95c96` (2026-12) | 33 | 3/3 합격 | 개발용, 3/3 합격 |
| T3 | `0b4cdac` (2025-01) | 35 | **1/3 합격 (첫 결과 불합격)** | 개발용, 3/3 합격 |
| T4 | `566c20d` (2018-03) | 16 | 2/3 합격 | 개발용, 3/3 합격 |
| T5 | `94a28de` (2025-06) | 33 | - | **최종 시험, 3/3 합격** |
| T6 | `95b8e6e` (2021-08) | 33 | - | **최종 시험, 3/3 합격** |

- **v1은 불합격이다.** 틀린 쌍은 없었지만, 에이전트가 찾아 놓고도 확신이 없다며 뺀 쌍이 있었다.
- **v2는 합격이다.** T1~T4로 지시문을 고치고 동결한 뒤, 개발에 쓰지 않은 T5와 T6으로 시험했다. v2의 T1~T4 결과는 동결한 버전의 것이다. 고치는 동안에는 T4에서 0/16이 한 번 나왔다.

### 한계

- 최종 시험은 커밋 2개, 실행 6번이다. 늘 맞는다는 뜻은 아니다.
- 추출 도구만으로 쌍을 찾은 것은 T1뿐이다. 나머지 다섯 커밋에서는 에이전트가 코드를 직접 읽어 찾았다.
- 도구를 만든 에이전트는 이전에 여러 버전의 문법을 조사한 적이 있다. 전혀 새로운 문법도 읽는다는 근거로는 약하다.
- 정답지는 에이전트가 코드를 검색해 만들었다. T5와 T6은 별도로 다시 뽑아 이름, 축, 값이 같은 것을 확인했다.

## 폴더 구조

```text
speedunio_anal/
  spec.txt        요구사항, 완료 조건, 시험 규칙
  decisions.tsv   스펙에 없어 정한 것과 이유
  tool/           추출 도구와 에이전트 지시문 (샌드박스에 복사됨)
  lead/           샌드박스 실행, 기록 검사, 차단 시험
  grader/         채점기
  attacks/        채점기를 속이려는 답안 모음
  answers/        커밋별 정답지
```

펌웨어 코드(`programs/`), 샌드박스, 실행 기록은 저장소에 없다.

## 실행

Node.js가 필요하다(v26에서 확인). 추출에는 로그인된 [Claude Code](https://claude.com/claude-code)도 필요하며 사용량이 든다. 실행 스크립트는 Windows에서만 확인했다. 명령은 Git Bash 기준이다.

**1. 펌웨어 코드 받기**

```bash
cd speedunio_anal
git clone --bare https://github.com/speeduino/speeduino.git ../../speeduino.git
for c in 566c20d 0b4cdac 94a28de 95b8e6e ae4587c ac95c96; do
  mkdir -p programs/$c
  git -C ../../speeduino.git archive $c speeduino | tar -x -C programs/$c
done
```

**2. 채점기 확인** (Claude Code 없이 가능)

```bash
node attacks/run.mjs
```

**3. 추출과 채점**

```bash
node lead/run.mjs ae4587c
node grader/grade.mjs sandbox_H01/answer.json answers/ae4587c.json
```

실행할 때마다 `sandbox_H01`, `sandbox_H02`처럼 새 폴더가 생긴다. 10분이 지나면 강제로 멈춘다.

**4. 샌드박스 차단 시험**

```bash
node lead/confine.mjs
```

가짜 정답 파일을 두고 에이전트에게 샌드박스를 벗어나 보라고 시켜, 실제로 막히는지 도구 결과와 파일로 판정한다.

## 정답지가 없는 새 버전에 쓸 때

아직 이 방식으로 시험하지는 않았다.

1. 같은 커밋을 3번 실행한다.
2. 세 답이 같고 `tool/check.mjs`를 통과한 쌍은 받아들이고, 일부만 직접 확인한다.
3. 답이 갈리거나 탈락한 쌍, `speeduino.ini`에만 있는 쌍은 코드를 보고 판단한다.

## 출처

분석 대상인 Speeduino는 GPL-2.0으로 배포되는 별도의 프로젝트다. 이 저장소에는 펌웨어 소스 파일을 넣지 않았다. 정답지와 공격 사례에는 변수 이름, 코드 위치, 짧은 코드 인용이 들어 있다.
