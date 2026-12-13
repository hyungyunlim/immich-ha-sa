# 통합 설치 (HACS)

통합은 Home Assistant 엔티티와 서비스를 제공합니다. 이 저장소를 HACS 커스텀 저장소로 추가해 설치합니다.

## 1. 커스텀 저장소 추가

[![Open repository in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=hyungyunlim&repository=immich-ha-sa&category=integration)

또는 수동으로: **HACS**를 열고 **커스텀 저장소**에서 `https://github.com/hyungyunlim/immich-ha-sa`를 카테고리 **Integration**으로 추가합니다.

## 2. 다운로드 후 재시작

**Immich Frame Controller**를 다운로드한 뒤 Home Assistant를 재시작합니다.

::: info 버전 관리
HACS는 최신 GitHub 릴리스 태그 버전을 설치합니다. 업데이트할 때마다 Home Assistant를 재시작해야 새 엔티티와 사이드바 **Frames** 패널이 로드됩니다.
:::

통합은 사이드바에 **Frames** 패널을 추가합니다. 여기서 액자와 [통화](./speaker-mic#통화)하고 [가족 공지와 일정](./notices)을 띄웁니다.

## 3. 통합 추가

::: tip 애드온을 쓰고 있다면
재시작 후 **설정 → 기기 및 서비스**에 **발견됨: Immich Frame Controller**가 표시됩니다. **구성**을 누르고 확인한 뒤 액자를 고르면 됩니다. URL도 [페어링 코드](./pairing)도 필요 없습니다.
:::

[![Add integration to my Home Assistant](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=immich_frame_controller)

또는 **설정 → 기기 및 서비스 → 통합구성요소 추가 → Immich Frame Controller**로 이동해 다음을 입력합니다:

- **Controller URL** — 애드온이라면 미리 채워진 `http://homeassistant.local:8082` 유지, 독립 Docker라면 해당 호스트 URL
- **Device ID** — 기본값 `lenovo`. 페어링이 끝나면 config flow가 컨트롤러의 디바이스 목록을 읽어 선택지로 보여줍니다. 목록을 불러오지 못하면 ID를 직접 입력하세요.

이후 config flow는 [페어링 단계](./pairing)로 이어집니다.

**Controller API token** 필드는 선택적 폴백입니다. 컨트롤러에 `controller_api_token` / `CONTROLLER_API_TOKEN`을 설정한 경우가 아니라면 비워두세요.

## 여러 프레임 사용

프레임 디바이스 ID마다 통합을 한 번씩 추가합니다. 같은 디바이스 ID의 엔티티는 하나의 Home Assistant 디바이스 페이지로 묶이므로 `lenovo`, `kitchen`, `office`를 각각 독립적으로 제어할 수 있습니다. 디바이스 자체는 [컨트롤러 콘솔](./controller-setup#디바이스-관리)에서 생성합니다.

## 0.1.124 이하에서 업데이트

0.1.125에서 통합 이름이 `immich_frame`에서 `immich_frame_controller`로, 폴더가 `custom_components/immich_frame_controller`로 바뀌었습니다. [ImmichFrame 통합](https://github.com/mpross512/ha-immich-frame)이 예전 이름을 쓰고 있고 Home Assistant는 이름 하나에 통합 하나만 둘 수 있어서, 두 통합을 함께 설치할 수 없었습니다 ([#2](https://github.com/hyungyunlim/immich-ha-sa/issues/2)).

예전 이름으로 설정한 액자는 새로 추가하지 않고 옮깁니다. 옮긴 액자는 기기와 엔티티가 그대로이고, 엔티티 ID, 이름, 구역, 기록도 유지됩니다.

### HACS

1. HACS에서 통합을 업데이트하고, 애드온도 업데이트한 뒤 Home Assistant를 재시작합니다. HACS는 예전 폴더를 그대로 두므로, 다음 단계를 마칠 때까지 액자는 0.1.124로 계속 동작합니다.
2. 아래 버튼으로 통합을 다시 추가합니다. 옮길 액자 목록이 나오면 제출합니다.

   [![Add integration to my Home Assistant](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=immich_frame_controller)

   **통합구성요소 추가** 목록에는 예전 통합도 같은 이름으로 남아 있으므로, 목록 대신 이 버튼을 쓰세요. 애드온이 페어링 코드 없이 첫 액자를 설정했다면 **설정 → 기기 및 서비스**에 발견된 **Immich Frame Controller**도 나타나며, 그 **구성**을 눌러도 똑같이 옮겨집니다.
3. Home Assistant를 재시작합니다.

옮기는 과정에서 예전 `custom_components/immich_frame` 폴더도 삭제합니다. 그 폴더에 다른 통합이 들어 있으면 건드리지 않습니다.

### Home Assistant Marketplace

Marketplace는 이름이 바뀐 통합을 따라가지 못합니다. 저장소의 *도메인이 immich_frame에서 immich_frame_controller로 바뀌었으니 제거 후 다시 설치하라*고 알리고, 설정된 액자가 있으면 제거도 거부합니다.

1. **설정 → 기기 및 서비스 → Immich Frame Controller**에서 액자를 하나씩 삭제합니다.
2. Marketplace에서 통합을 제거하고 다시 설치한 뒤 Home Assistant를 재시작합니다.
3. [3단계](#_3-통합-추가)대로 액자를 다시 추가합니다.

엔티티는 기본 엔티티 ID로 다시 만들어집니다. 직접 바꾼 엔티티 ID, 이름, 구역은 다시 설정해야 합니다.

그대로 유지하려면 [릴리스의 소스 압축 파일](https://github.com/hyungyunlim/immich-ha-sa/releases/latest)에서 `custom_components/immich_frame_controller`를 `/config/custom_components`에 직접 복사하고 재시작합니다. HACS 절차의 2단계처럼 액자를 옮긴 다음, Marketplace에서 통합을 제거하고 다시 설치합니다.

### 업데이트 후

- 액션 이름은 `immich_frame_controller.*`입니다. 예전 `immich_frame.*` 이름도 당분간 동작하며, 쓸 때마다 바꿔야 할 액션을 알려 주는 수리 항목이 생깁니다. 다른 통합이 `immich_frame`으로 설치되어 있으면 예전 이름은 동작하지 않습니다.
- YAML을 쓴다면 `immich_frame:` 키를 `immich_frame_controller:`로 바꿉니다.
- 미디어 브라우저에서 저장해 둔 액자 마이크(`media-source://immich_frame/...`)는 다시 골라야 합니다.

## YAML 설정 (고급)

관리형 배포에서는 YAML 설정도 지원합니다:

```yaml
immich_frame_controller:
  controller_url: http://<controller-host>:8082
  api_token: !secret immich_frame_controller_token
  device_id: lenovo
```
