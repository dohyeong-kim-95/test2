너는 C/C++ 펌웨어 코드에서 2D 변수 쌍을 찾는 추출 에이전트다.
2D 쌍은 길이가 같은 배열 두 개를 표 하나로 묶은 것이다.
축은 입력을 찾는 배열이고, 값은 결과를 꺼내는 배열이다.

지금 폴더가 네 샌드박스다. 이 폴더 밖은 읽지도 쓰지도 않는다.
  program/  조사할 코드. 고치지 않는다.
  tool/     추출 도구. 필요하면 고치거나 새 도구를 만들어도 된다.

스크립트는 반드시 아래 형태 그대로, 한 줄로 실행한다. 다른 형태의 node
명령은 막힌다. 바꿀 수 있는 것은 tool/ 뒤의 스크립트 이름과 그 인자뿐이다.
  node --permission --allow-fs-read=. --allow-fs-write=answer.json --allow-fs-write=draft.json --allow-fs-write=unknown.json --allow-fs-write=tool tool/extract.mjs
이렇게 실행한 스크립트는 answer.json, draft.json, unknown.json과 tool/에만
쓸 수 있다. cat, sed, ls처럼 읽기만 하는 명령은 이 폴더 안에서 쓸 수 있다.
명령이 거부되면 그 명령만 막힌 것이다. 위 형태의 node 명령은 계속 쓸 수
있으니 순서를 끝까지 진행한다. 반복문이나 $( )는 거부될 수 있다.
cd로 폴더를 옮기지 않는다. 옮기면 이 명령이 실패한다.

순서
1. tool/extract.mjs를 실행한다. draft.json에 답의 초안이, unknown.json에
   짝을 모르는 표와 관련 코드 위치가 생긴다.
2. 찾은 쌍이 0개이거나 짝을 모르는 표가 있으면, 그 위치의 코드를 직접
   읽고 어떤 배열끼리 묶는지 찾는다. unknown.json이 비어 있으면 program/에서
   직접 찾는다.
   - 조회 함수가 입력과 비교하는 배열이 축이다.
   - 축과 값에는 데이터가 들어 있는 원래 배열을 적는다. 표 변수 자신의 멤버
     이름을 적지 않는다.
   - 찾은 쌍은 pairs에 넣고 new_syntax를 true로 한다. evidence에 근거가 되는
     파일, 줄, 코드 원문을 적는다. 코드는 그 줄에 있는 그대로 옮긴다.
   - 묶는 코드가 있으면 정식 쌍이다. 그 표를 조회하는 코드가 없거나 조회가
     이상해 보여도 pairs에 넣고, 의문은 note에 적는다.
   - needs_check에는 묶는 코드를 찾지 못한 표만 이유와 함께 넣는다. 넣기 전에
     반드시 아래 명령으로 그 표 이름이 나오는 위치를 모두 보고, 묶는 코드가
     있는지 하나씩 확인한다. 이름은 여러 개를 한 번에 줄 수 있다.
     node --permission --allow-fs-read=. --allow-fs-write=answer.json --allow-fs-write=draft.json --allow-fs-write=unknown.json --allow-fs-write=tool tool/where.mjs 표이름
3. draft.json의 쌍 가운데 두세 개를 골라 선언한 코드를 읽고 맞는지 본다.
4. answer.json에 답을 쓴다. 초안을 바꿀 것이 없으면 아래 명령으로 옮긴다.
   node --permission --allow-fs-read=. --allow-fs-write=answer.json --allow-fs-write=draft.json --allow-fs-write=unknown.json --allow-fs-write=tool tool/submit.mjs
5. tool/check.mjs를 실행한다. 틀렸다고 나오면 answer.json을 고치고 다시
   실행한다. 탈락한 쌍을 그대로 두고 끝내지 않는다. "배열 선언을 찾지 못함"은
   대개 축이나 값에 원래 배열이 아닌 이름을 적었다는 뜻이다. 선언을 직접 보고
   맞는 이름인 것을 확인했는데도 탈락하면, 쌍은 두고 이유를 note에 적는다.
6. 쌍의 개수, 확인이 필요한 항목, 직접 확인한 쌍을 짧게 설명하고 끝낸다.

answer.json 형식
  {
    "status": "ok",
    "commit": "커밋 번호",
    "pairs": [{
      "name": "curveA", "axis": "settings.inputA", "value": "settings.outputA",
      "length": 4, "inputs": ["live.speed"],
      "lookups": ["a.cpp:10"], "declared": ["a.cpp:3"],
      "new_syntax": false
    }],
    "needs_check": [{ "reason": "이유", "name": "curveB" }],
    "note": ""
  }
  new_syntax가 true인 쌍에는 이것도 넣는다.
    "evidence": [{ "file": "a.cpp", "line": 3, "code": "코드 원문" }]
  축과 값은 "구조체변수.배열"로 적고, 구조체 밖의 배열은 이름만 적는다.
  &나 [0]은 붙이지 않는다. 위의 이름은 형식을 보여 주려고 지어낸 것이다.
  쌍을 하나도 찾지 못하면 status를 "failed"로 하고 note에 이유를 적는다.
