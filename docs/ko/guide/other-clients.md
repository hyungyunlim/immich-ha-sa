# Kiosk Satellite와 이미지 URL

`/frame/<device-id>`의 액자 페이지는 어느 안드로이드 키오스크 브라우저에서나 돌아갑니다. 컨트롤러가 직접 제어하는 앱은 [FreeKiosk](./freekiosk)입니다. 밝기, 볼륨, 화면 전원, [액자 스피커와 마이크](./speaker-mic), 통화가 모두 FreeKiosk의 Remote API를 거칩니다. 그 밖에 두 가지 방법으로도 액자를 띄울 수 있습니다:

- **웹사이트 화면보호기**: Kiosk Satellite 같은 앱의 화면보호기에서 같은 액자 페이지를 엽니다.
- **이미지 URL**: `/frame/<device-id>/image`. 웹 페이지 대신 사진 한 장을 보여주는 앱과 기기용입니다. Kiosk Satellite의 Image URL 화면보호기, 전자잉크나 ESPHome 액자 등.

## 클라이언트 고르기

| | FreeKiosk | Kiosk Satellite 웹사이트 | 이미지 URL |
| --- | --- | --- | --- |
| Home Assistant의 앨범·인물·프로필·필터를 따라 사진 선택 | 예 | 예 | 예 |
| 시계, 날씨, 사진 정보, 공지, 캘린더, 비 | 예 | 예 | 아니요, 사진만 |
| 비디오 | 예 | 예 | 건너뜀 |
| 다음, 이전, 일시정지, 새로고침 버튼 | 예 | 예 | 아니요 |
| Home Assistant에서 밝기·볼륨·화면 제어 | 컨트롤러의 [FreeKiosk 엔티티](./freekiosk#home-assistant에-생기는-것) | Kiosk Satellite 자체의 ESPHome 기기 | 클라이언트 자체 제어 |
| 액자 스피커, 액자 마이크, 통화 | 예 | 아니요 | 아니요 |
| 기기 부하 | WebView 안의 웹 페이지 | WebView 안의 웹 페이지 | 슬라이드마다 이미지 한 장, WebView 없음 |

권장 클라이언트는 여전히 FreeKiosk입니다. 이 가이드의 모든 기능이 FreeKiosk에서 동작하고, 오픈소스(MIT)이며, Android 8.0 이상에서 Google Play로 설치합니다.

[Kiosk Satellite](https://github.com/jxlarrea/kiosk-satellite)는 Home Assistant 벽걸이 패널이나 음성 위성을 겸하는 태블릿에 어울리고, Android 7.0 이상에서 돌아갑니다. Image URL 화면보호기는 웹 슬라이드쇼를 돌리기에 느린 기기에 어울립니다. 개인 용도로 무료(CC BY-NC-ND 4.0)이고, 웹사이트에서 APK로 설치합니다.

## 이미지 URL

[컨트롤러 콘솔](./controller-setup)에 나오는 액자 URL 끝에 `/image`를 붙입니다:

```text
http://<controller-host>:8082/frame/<device-id>/image
http://<controller-host>:8082/f/<alias>/image
```

요청할 때마다 immich-kiosk가 액자의 현재 설정으로 고른 JPEG 한 장을 돌려줍니다:

- 앨범, 인물(과 **Require All People**), 날짜 필터, **Newest Filter**, **Album Order**, **Show Archived**
- **Frame Orientation**: *Portrait only*나 *Landscape only*는 그 방향의 사진만 고르고, 나머지 옵션은 아무 사진이나 고릅니다

앨범에서는 *newest*와 *oldest* 순서가 요청마다 다음 사진을 가져오고, 무작위 순서는 모든 사진을 한 번씩 보여준 뒤에 반복합니다. immich-kiosk는 클라이언트가 5분 안에, 또는 액자의 **Duration**에 1분을 더한 시간이 더 길면 그 안에 다시 요청하는 동안 이 위치를 기억합니다. 그보다 오래 쉬면 앨범을 처음부터 다시 시작하므로, 드물게 가져오는 클라이언트라면 **Duration**을 그 주기에 맞게 늘리세요.

Home Assistant에서 앨범, 프로필, 필터를 바꾸면 다음 사진부터 적용되므로 클라이언트의 주소는 그대로 둡니다. kiosk 비밀번호는 컨트롤러가 붙이므로 이미지 클라이언트에는 전달되지 않습니다.

페이지 위에 그려지는 것은 이미지 URL에 들어가지 않습니다: 시계, 날씨, 사진 정보와 설명, 전환 효과(클라이언트가 직접 처리), 공지, 캘린더, 비. 슬립 스케줄과 다음·이전·일시정지 버튼도 적용되지 않습니다. 밤에는 클라이언트 자체의 화면 제어나 스케줄로 화면을 끄세요.

시험해 보려면 브라우저에서 주소를 여세요. 새로고침할 때마다 다른 사진이 나옵니다. immich-kiosk 0.46 이상은 응답 헤더 `X-Immich-Asset-ID`로 그 사진의 Immich 자산도 알려줍니다. immich-kiosk가 사진을 주지 못하면 컨트롤러는 immich-kiosk의 HTTP 상태를 담아 `502`로 답합니다. 401이면 kiosk 비밀번호가 틀린 것입니다.

### Kiosk Satellite

1. Kiosk Satellite의 화면보호기 설정에서 **Image URL** 모드를 고릅니다.
2. **Image URL**에 액자의 이미지 주소를 넣습니다.
3. **Seconds per photo**를 정합니다(기본 60). Kiosk Satellite는 슬라이드마다 주소를 다시 가져옵니다.
4. **Transition**과 **Fill the screen**은 취향대로 고릅니다.

가져오기에 실패하면 Kiosk Satellite는 지금 사진을 그대로 두고 30초 뒤에 다시 시도합니다. 다른 옵션은 [화면보호기 문서](https://kiosksatellite.com/docs/screensavers/)를 참고하세요.

### 다른 이미지 클라이언트

URL에서 이미지를 내려받는 클라이언트라면 전자잉크 액자든 ESPHome 디스플레이든 똑같이 동작합니다. 요청할 때마다 새 사진을 고르므로, 사진을 바꾸고 싶은 주기로만 가져오세요.

## Kiosk Satellite 웹사이트 화면보호기

액자 페이지의 모든 표시를 유지하려면 이미지 URL 대신 Kiosk Satellite의 **Website** 화면보호기에 액자의 고정 URL(`/f/<alias>`)을 넣으세요.

- 컨트롤러 콘솔에서 그 디바이스의 **Remote Control**은 `none`으로 둡니다. 컨트롤러의 밝기·볼륨·화면 엔티티, 액자 스피커, 액자 마이크는 FreeKiosk가 필요합니다.
- 화면, 밝기, 볼륨은 Home Assistant에 있는 Kiosk Satellite 자체 ESPHome 기기의 엔티티로 제어합니다.
- 다음, 이전, 일시정지, 새로고침은 액자 페이지로 직접 전달되므로 그대로 동작합니다.
