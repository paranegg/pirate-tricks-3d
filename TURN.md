# TURN 중계 설정

이 정적 빌드는 PeerJS 시그널링과 기존 STUN 서버로 직접 연결합니다. 이동통신망이나 방화벽에서 중계가 필요하면 연결이 실패할 수 있습니다. 중계 없는 상태에서 `?relay=1`을 지정하면 직접 연결을 시도하지 않고 안내를 표시합니다. `?turn=`으로 외부 주소를 지정할 수 없습니다.

## 중계를 활성화하려면

1. 기존에 공개된 자격 증명은 공급자 콘솔에서 폐기하고 사용량을 확인하세요. 저장소 변경만으로 기존 자격이 폐기되거나 커밋 기록이 삭제되지는 않습니다.
2. 게임과 같은 HTTPS 출처에 인증된 세션용 POST 처리기를 마련하세요. 정적 호스팅만으로는 발급할 수 없습니다. 서버에서 권한과 요청 출처를 검증하고 요청 횟수 및 사용량을 제한하세요. 공급자 관리 키는 서버에만 둡니다.
3. 응답에 `Cache-Control: no-store`를 지정하고 JSON 객체로 `iceServers`와 `expiresAt`을 반환하세요. `iceServers`는 RTCIceServer 배열이며 각 항목에는 `urls`, `username`, `credential`이 필요합니다. `expiresAt`은 UTC 기준 Unix 밀리초로, 남은 유효시간이 1분 이상 48시간 이하여야 합니다. 서버가 실제 만료 시각을 보장해야 합니다. 현재 게임이 끝날 때까지 유효한 자격을 사용하세요. [Metered 교체 지침](https://www.metered.ca/docs/turnserver-guides/rotating-turn-credentials/)에 따라 미리 자격을 준비하고 [계정에 허용된 서버](https://www.metered.ca/docs/turnserver-guides/turnserver-regions/)를 선택하세요.
4. 서버가 준비된 뒤 `src/network.js`의 `TURN_CREDENTIALS_PATH`에 쿼리 문자열 없는 루트 상대 경로를 설정하세요. 기본값은 빈 문자열입니다. 방 생성과 참가, 재연결 때마다 새로 요청합니다. 4초 안에 유효한 응답이 없으면 일반 모드에서는 직접 연결을 계속 시도합니다.

## 확인

- 정적 빌드는 `node --test tests/turn.test.cjs`로 모의 응답을 검사합니다. Node.js 18 이상을 사용하세요.
- 발급기 설정 뒤 두 기기에서 `?relay=1`로 방을 만들고 참가하세요. 서로 다른 네트워크에서 실제 데이터 교환과 선택된 ICE 후보 유형이 `relay`인지 확인하세요. 모의 테스트로는 실제 중계 성공을 확인할 수 없습니다.
