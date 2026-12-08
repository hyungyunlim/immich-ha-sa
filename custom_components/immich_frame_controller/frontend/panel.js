// Frames panel: everything you do with the frames themselves, in one sidebar page.
//   Calls   - two-way WebRTC audio with frames running Frame Mic 0.6+. The offer goes through
//             Home Assistant (/api/immich_frame_controller/call); audio flows straight to the frame.
//   Notices - short family notices the frames show as a pill over the slideshow.
//   Agenda  - upcoming events from Home Assistant calendars, chosen per frame, shown between the notices,
//             and rain from a chosen rain sensor.

const STRINGS = {
  en: {
    title: "Frames",
    tabCalls: "Calls",
    tabNotices: "Notices",
    tabAgenda: "Calendar & rain",
    calendars: "Calendars",
    rain: "Rain",
    rainOff: "Don't show rain",
    rainHint: "Pick a rain sensor (such as KMA AWS Weather's) to show in the pill when rain starts, how hard it falls, and when it stops.",
    agendaOff: "With no calendars and the widget off, this frame shows no agenda.",
    noFrames: "No frames are set up yet.",
    days1: "Today only",
    days3: "Next 3 days",
    days7: "Next week",
    widget: "Show as a calendar widget",
    widgetHint: "On: the frame shows this month's calendar with the events in a card, with notices in their own pill above it. Off: events take turns with the notices in the pill.",
    save: "Save",
    saved: "Saved",
    upcoming: "Coming up on this frame",
    noEvents: "No upcoming events.",
    noCalendars: "Home Assistant has no calendars yet.",
    dayToday: "Today",
    dayTomorrow: "Tomorrow",
    allDay: "All day",
    weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    call: "Call",
    hangup: "Hang up",
    mute: "Mute",
    unmute: "Unmute",
    ready: "Ready",
    off: "Turn on Frame Mic Stream to call",
    unsupported: "Needs Frame Mic 0.6 or newer",
    busy: "In a call on another device (calling takes over)",
    connecting: "Connecting…",
    connected: "On call",
    muted: "muted",
    ended: "Call ended",
    failed: "Could not connect. Calls need the home network or the VPN.",
    insecure: "Calls need HTTPS. Open Home Assistant through its https:// address.",
    noMic: "No frames have a Frame Mic key yet.",
    noticePlaceholder: "e.g. 🍽️ Dinner out at 7 tonight",
    allFrames: "All frames",
    forever: "Until deleted",
    hour: "1 hour",
    today: "Until tonight",
    tomorrow: "Until tomorrow night",
    week: "1 week",
    send: "Show on frames",
    remove: "Delete",
    edit: "Edit",
    saveEdit: "Save changes",
    cancel: "Cancel",
    keepDuration: "Keep: {when}",
    untilDate: "until {date}",
    noNotices: "No notices on the frames right now.",
  },
  ko: {
    title: "액자",
    tabCalls: "통화",
    tabNotices: "공지",
    tabAgenda: "일정·비",
    calendars: "캘린더",
    rain: "비 소식",
    rainOff: "표시 안 함",
    rainHint: "비 센서(기상청 AWS 등)를 고르면 비가 오기 시작할 때, 얼마나 세게 오는지, 그쳤을 때를 알약에 보여 줘요.",
    agendaOff: "캘린더를 고르지 않고 위젯도 끄면 이 액자에는 일정이 나오지 않아요.",
    noFrames: "아직 설정된 액자가 없어요.",
    days1: "오늘만",
    days3: "3일",
    days7: "1주일",
    widget: "달력 위젯으로 보기",
    widgetHint: "켜면 이 액자에 이번 달 달력과 일정이 카드로 뜨고, 공지는 그 위에 따로 알약으로 나와요. 끄면 일정이 공지와 함께 알약에 번갈아 나와요.",
    save: "저장",
    saved: "저장했어요",
    upcoming: "이 액자에 표시될 일정",
    noEvents: "다가오는 일정이 없어요.",
    noCalendars: "Home Assistant에 캘린더가 없어요.",
    dayToday: "오늘",
    dayTomorrow: "내일",
    allDay: "종일",
    weekdays: ["일", "월", "화", "수", "목", "금", "토"],
    call: "통화",
    hangup: "끊기",
    mute: "음소거",
    unmute: "음소거 해제",
    ready: "대기",
    off: "Frame Mic Stream 스위치를 켜야 통화할 수 있어요",
    unsupported: "Frame Mic 0.6 이상이 필요해요",
    busy: "다른 기기에서 통화 중 (통화하면 넘겨받아요)",
    connecting: "연결 중…",
    connected: "통화 중",
    muted: "음소거",
    ended: "통화가 끝났어요",
    failed: "연결하지 못했어요. 집 와이파이나 VPN에서만 통화할 수 있어요.",
    insecure: "통화는 HTTPS에서만 돼요. https:// 주소로 Home Assistant에 접속하세요.",
    noMic: "Frame Mic 키가 설정된 액자가 없어요.",
    noticePlaceholder: "예: 🍽️ 오늘 저녁 7시 외식",
    allFrames: "모든 액자",
    forever: "지울 때까지",
    hour: "1시간",
    today: "오늘 밤까지",
    tomorrow: "내일 밤까지",
    week: "1주일",
    send: "액자에 띄우기",
    remove: "삭제",
    edit: "수정",
    saveEdit: "수정 저장",
    cancel: "취소",
    keepDuration: "그대로: {when}",
    untilDate: "{date}까지",
    noNotices: "지금 액자에 띄운 공지가 없어요.",
  },
};

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const errorMessage = (err) => err?.body?.message || err?.message || err?.error || String(err);

// Waits until the offer holds every ICE candidate, so one request carries the whole offer.
const gatheringDone = (pc, ms) =>
  new Promise((resolve) => {
    if (pc.iceGatheringState === "complete") return resolve();
    pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && resolve());
    setTimeout(resolve, ms);
  });

// End of a local day, `days` from today.
const endOfDay = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(23, 59, 0, 0);
  return date;
};

// All-day events come as YYYY-MM-DD and mean local midnight
const eventDate = (value, allDay) => (allDay ? new Date(`${value}T00:00:00`) : new Date(value));
const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const eventEnd = (item) =>
  item.end ? eventDate(item.end, item.allDay) : new Date(eventDate(item.start, item.allDay).getTime() + 3600_000);

const DURATIONS = {
  forever: () => null,
  hour: () => new Date(Date.now() + 3600_000),
  today: () => endOfDay(0),
  tomorrow: () => endOfDay(1),
  week: () => new Date(Date.now() + 7 * 86400_000),
};

class ImmichFramePanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._frames = [];
    this._notices = [];
    this._noticeFrames = new Set(); // frames chosen in the notice form; empty means every frame
    this._errors = {};
    this._call = null; // { entryId, state, pc, stream, muted, rtt, stats }
    try {
      this._tab = localStorage.getItem("immich-frame-panel-tab") || "calls";
    } catch (err) {
      this._tab = "calls";
    }
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (first) {
      this._lang = (hass.language || "en").startsWith("ko") ? "ko" : "en";
      this._t = STRINGS[this._lang];
      this._build();
      this._startPolling();
    }
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
  }

  connectedCallback() {
    if (this._hass) this._startPolling();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._timer = null;
    this._hangup(); // leaving the panel ends the call
  }

  _startPolling() {
    if (this._timer) return;
    this._load();
    this._timer = setInterval(() => !this._call && this._load(), 10000);
  }

  async _load() {
    try {
      const [frames, notices] = await Promise.all([
        this._hass.callApi("GET", "immich_frame_controller/frames"),
        this._hass.callApi("GET", "immich_frame_controller/notices"),
      ]);
      this._frames = frames;
      this._notices = notices;
      this._loadError = null;
    } catch (err) {
      this._loadError = errorMessage(err);
    }
    this._renderCalls();
    this._renderNotices();
    if (!this._agendaLoaded && !this._loadError) {
      this._agendaLoaded = true;
      this._loadAgenda();
    }
  }

  _selectTab(tab) {
    this._tab = tab;
    try {
      localStorage.setItem("immich-frame-panel-tab", tab);
    } catch (err) {
      // private mode: the tab is just not remembered
    }
    this.shadowRoot.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    this._callsEl.hidden = tab !== "calls";
    this._noticesEl.hidden = tab !== "notices";
    this._agendaEl.hidden = tab !== "agenda";
  }

  // ---- Calls ---------------------------------------------------------------------------------------

  async _start(frame) {
    const t = this._t;
    this._hangup();
    this._errors = {};
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      this._errors[frame.entry_id] = t.insecure;
      this._renderCalls();
      return;
    }
    const call = (this._call = { entryId: frame.entry_id, state: "connecting", muted: false });
    this._audio.play().catch(() => {}); // unlocks playback while still inside the click (iOS)
    this._renderCalls();
    try {
      call.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      // STUN, plus Cloudflare TURN when the controller has a key, so calls also work from outside
      const { iceServers } = await this._hass
        .callApi("GET", `immich_frame_controller/call/${frame.entry_id}`)
        .catch(() => ({ iceServers: [] }));
      if (this._call !== call) return;
      const pc = (call.pc = new RTCPeerConnection({ iceServers }));
      call.stream.getTracks().forEach((track) => pc.addTrack(track, call.stream));
      pc.ontrack = (event) => {
        this._audio.srcObject = event.streams[0] || new MediaStream([event.track]);
        this._audio.play().catch(() => {});
      };
      pc.onconnectionstatechange = () => {
        if (this._call !== call) return;
        if (pc.connectionState === "connected") {
          call.state = "connected";
          this._renderCalls();
        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          this._hangup();
          this._errors[frame.entry_id] = pc.connectionState === "failed" ? t.failed : t.ended;
          this._renderCalls();
        }
      };
      await pc.setLocalDescription(await pc.createOffer());
      await gatheringDone(pc, 3000);
      if (this._call !== call) return;
      const { sdp } = await this._hass.callApi("POST", `immich_frame_controller/call/${frame.entry_id}`, {
        sdp: pc.localDescription.sdp,
      });
      if (this._call !== call) return;
      await pc.setRemoteDescription({ type: "answer", sdp });
      call.stats = setInterval(() => this._updateRtt(call), 2000);
    } catch (err) {
      if (this._call !== call) return;
      this._hangup(false);
      this._errors[frame.entry_id] = errorMessage(err);
      this._renderCalls();
    }
  }

  _hangup(notifyFrame = true) {
    const call = this._call;
    if (!call) return;
    this._call = null;
    clearInterval(call.stats);
    call.pc?.close();
    call.stream?.getTracks().forEach((track) => track.stop());
    if (this._audio) this._audio.srcObject = null;
    if (notifyFrame) this._hass.callApi("DELETE", `immich_frame_controller/call/${call.entryId}`).catch(() => {});
    this._renderCalls();
  }

  _toggleMute() {
    const call = this._call;
    if (!call?.stream) return;
    call.muted = !call.muted;
    call.stream.getAudioTracks().forEach((track) => (track.enabled = !call.muted));
    this._renderCalls();
  }

  async _updateRtt(call) {
    const stats = await call.pc.getStats();
    stats.forEach((s) => {
      if (s.type === "candidate-pair" && s.nominated && s.state === "succeeded" && s.currentRoundTripTime != null) {
        call.rtt = Math.round(s.currentRoundTripTime * 1000);
      }
    });
    const status = this._call === call && this.shadowRoot.getElementById("status");
    if (status) status.textContent = this._statusText(call);
  }

  _statusText(call) {
    const t = this._t;
    if (call.state !== "connected") return t.connecting;
    return [t.connected, call.rtt != null && `RTT ${call.rtt} ms`, call.muted && t.muted].filter(Boolean).join(" · ");
  }

  _renderCalls() {
    if (!this._callsEl) return;
    const t = this._t;
    if (this._loadError) {
      this._callsEl.innerHTML = `<div class="error">${escapeHtml(this._loadError)}</div>`;
      return;
    }
    const frames = this._frames.filter((frame) => frame.mic);
    if (!frames.length) {
      this._callsEl.innerHTML = `<div class="empty">${escapeHtml(t.noMic)}</div>`;
      return;
    }
    this._callsEl.innerHTML = frames
      .map((frame) => {
        const call = this._call?.entryId === frame.entry_id ? this._call : null;
        const status = call
          ? this._statusText(call)
          : !frame.supported
            ? t.unsupported
            : !frame.enabled
              ? t.off
              : frame.call && frame.call !== "idle"
                ? t.busy
                : t.ready;
        const actions = call
          ? `<button class="quiet" data-action="mute">${escapeHtml(call.muted ? t.unmute : t.mute)}</button>
             <button class="danger" data-action="hangup">${escapeHtml(t.hangup)}</button>`
          : `<button data-action="call" data-entry="${escapeHtml(frame.entry_id)}"
               ${frame.supported && frame.enabled ? "" : "disabled"}>${escapeHtml(t.call)}</button>`;
        const error = this._errors[frame.entry_id];
        return `<ha-card>
          <div class="name">${escapeHtml(frame.name)}</div>
          <div class="status ${call?.state === "connected" ? "live" : ""}" ${call ? 'id="status"' : ""}>${escapeHtml(status)}</div>
          ${error ? `<div class="error">${escapeHtml(error)}</div>` : ""}
          <div class="actions">${actions}</div>
        </ha-card>`;
      })
      .join("");
  }

  // ---- Notices -------------------------------------------------------------------------------------

  async _sendNotice(event) {
    event.preventDefault();
    const form = event.target;
    const text = form.text.value.trim();
    if (!text) return;
    form.send.disabled = true;
    this._noticeError = null;
    try {
      if (this._editing) {
        // "keep" leaves the end as it is
        const body = { text, device_ids: [...this._noticeFrames] };
        if (form.duration.value !== "keep") body.until = DURATIONS[form.duration.value]()?.toISOString() ?? null;
        await this._hass.callApi("PATCH", `immich_frame_controller/notices/${this._editing.id}`, body);
        this._editNotice(null);
      } else {
        const until = DURATIONS[form.duration.value]();
        await this._hass.callApi("POST", "immich_frame_controller/notices", {
          text,
          device_ids: [...this._noticeFrames],
          until: until ? until.toISOString() : undefined,
        });
        form.text.value = "";
      }
      this._notices = await this._hass.callApi("GET", "immich_frame_controller/notices");
    } catch (err) {
      this._noticeError = errorMessage(err);
    }
    form.send.disabled = false;
    this._renderNotices();
  }

  async _deleteNotice(id) {
    try {
      await this._hass.callApi("DELETE", `immich_frame_controller/notices/${id}`);
      this._notices = this._notices.filter((notice) => notice.id !== id);
      if (this._editing?.id === id) this._editNotice(null);
    } catch (err) {
      this._noticeError = errorMessage(err);
    }
    this._renderNotices();
  }

  // Loads a notice into the form above the list (or empties the form again with null)
  _editNotice(notice) {
    const t = this._t;
    const form = this._noticeForm;
    this._editing = notice;
    this._noticeError = null;
    form.querySelector('option[value="keep"]')?.remove();
    form.text.value = notice ? notice.text : "";
    form.send.textContent = notice ? t.saveEdit : t.send;
    form.cancel.hidden = !notice;
    // Frames removed since the notice was posted are dropped
    this._noticeFrames = new Set((notice?.deviceIds || []).filter((id) => this._frames.some((f) => f.device_id === id)));
    this._renderNotices();
    if (notice) {
      form.duration.insertAdjacentHTML(
        "afterbegin",
        `<option value="keep">${escapeHtml(t.keepDuration.replace("{when}", this._noticeEnd(notice)))}</option>`,
      );
      form.duration.value = "keep";
      form.text.focus();
      form.scrollIntoView({ block: "nearest" });
    } else {
      form.duration.value = "today";
    }
  }

  _noticeEnd(notice) {
    const format = new Intl.DateTimeFormat(this._lang, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
    return notice.until ? this._t.untilDate.replace("{date}", format.format(new Date(notice.until))) : this._t.forever;
  }

  _renderNotices() {
    if (!this._noticeListEl) return;
    const t = this._t;
    const names = Object.fromEntries(this._frames.map((f) => [f.device_id, f.name]));
    const chosen = this._noticeFrames;
    this._noticeFramesEl.innerHTML = [["", t.allFrames, !chosen.size], ...this._frames.map((f) => [f.device_id, f.name, chosen.has(f.device_id)])]
      .map(([id, name, on]) => `<button type="button" class="quiet ${on ? "active" : ""}" data-notice-frame="${escapeHtml(id)}"
          aria-pressed="${on}">${escapeHtml(name)}</button>`)
      .join("");
    this._noticeErrorEl.textContent = this._noticeError || "";
    if (!this._notices.length) {
      this._noticeListEl.innerHTML = `<div class="empty">${escapeHtml(t.noNotices)}</div>`;
      return;
    }
    this._noticeListEl.innerHTML = this._notices
      .map((notice) => {
        const where = notice.deviceIds?.length ? notice.deviceIds.map((id) => names[id] || id).join(", ") : t.allFrames;
        const id = escapeHtml(notice.id);
        return `<ha-card class="notice ${this._editing?.id === notice.id ? "editing" : ""}">
          <div class="notice-text">${escapeHtml(notice.text)}</div>
          <div class="row">
            <div class="status">${escapeHtml(where)} · ${escapeHtml(this._noticeEnd(notice))}</div>
            <button class="quiet" data-action="edit-notice" data-id="${id}">${escapeHtml(t.edit)}</button>
            <button class="quiet" data-action="delete-notice" data-id="${id}">${escapeHtml(t.remove)}</button>
          </div>
        </ha-card>`;
      })
      .join("");
  }

  // ---- Agenda --------------------------------------------------------------------------------------

  async _loadAgenda() {
    try {
      this._agenda = await this._hass.callApi("GET", "immich_frame_controller/agenda");
      this._agendaError = null;
    } catch (err) {
      this._agendaError = errorMessage(err);
    }
    this._renderAgenda();
  }

  async _saveAgenda(event) {
    event.preventDefault();
    const form = event.target;
    const checked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => input.value);
    form.save.disabled = true;
    try {
      this._agenda = await this._hass.callApi("POST", "immich_frame_controller/agenda", {
        device_id: this._agendaFrame,
        calendars: checked("calendar"),
        days: Number(form.days.value),
        widget: form.widget.checked,
        rain: form.rain.value,
      });
      this._agendaError = null;
      this._renderAgenda(true);
    } catch (err) {
      this._agendaError = errorMessage(err);
      this._renderAgenda();
    }
  }

  _eventParts(item) {
    const t = this._t;
    const start = eventDate(item.start, item.allDay);
    const days = Math.round((midnight(start) - midnight(new Date())) / 86400_000);
    const day = days <= 0 ? t.dayToday : days === 1 ? t.dayTomorrow : `${start.getMonth() + 1}/${start.getDate()} ${t.weekdays[start.getDay()]}`;
    const time = item.allDay ? t.allDay : start.toTimeString().slice(0, 5);
    return { day, today: days <= 0, time };
  }

  _renderAgenda(saved = false) {
    if (!this._agendaEl) return;
    const t = this._t;
    const agenda = this._agenda || { settings: { frames: {} }, items: {} };
    if (!this._frames.length) {
      this._agendaEl.innerHTML = `<div class="empty">${escapeHtml(t.noFrames)}</div>`;
      return;
    }
    const configured = agenda.settings.frames || {};
    if (!this._frames.some((f) => f.device_id === this._agendaFrame)) {
      this._agendaFrame = (this._frames.find((f) => configured[f.device_id]) || this._frames[0]).device_id;
    }
    const settings = configured[this._agendaFrame] || { calendars: [], days: 3, widget: false, rain: "" };
    // Rain sensors: KMA AWS Weather's (rainfall in its attributes) and anything named rain
    const rainSensors = Object.values(this._hass.states)
      .filter((state) => state.entity_id.startsWith("binary_sensor.")
        && ("rain_60m" in state.attributes || /rain|precip/i.test(state.entity_id) || state.entity_id === settings.rain))
      .map((state) => ({ id: state.entity_id, name: state.attributes.friendly_name || state.entity_id }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const calendars = Object.values(this._hass.states)
      .filter((state) => state.entity_id.startsWith("calendar."))
      .map((state) => ({ id: state.entity_id, name: state.attributes.friendly_name || state.entity_id }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const chosen = new Set(settings.calendars);
    const now = Date.now();
    const upcoming = (agenda.items?.[this._agendaFrame] || []).filter((item) => eventEnd(item).getTime() > now).slice(0, 20);
    this._agendaEl.innerHTML = `
      <div class="frame-tabs">
        ${this._frames.map((f) => `<button type="button" class="quiet ${f.device_id === this._agendaFrame ? "active" : ""}
            ${configured[f.device_id] ? "on" : ""}" data-agenda-frame="${escapeHtml(f.device_id)}">${escapeHtml(f.name)}</button>`).join("")}
      </div>
      <ha-card>
        <form class="compose">
          <div class="label">${escapeHtml(t.calendars)}</div>
          <div class="checks scroll">
            ${calendars.length
              ? calendars.map((c) => `<label><input type="checkbox" name="calendar" value="${escapeHtml(c.id)}"
                  ${chosen.has(c.id) ? "checked" : ""}>${escapeHtml(c.name)}
                  <span class="hint">${escapeHtml(c.id.slice("calendar.".length))}</span></label>`).join("")
              : `<div class="status">${escapeHtml(t.noCalendars)}</div>`}
          </div>
          <select name="days">
            ${[1, 3, 7].map((d) => `<option value="${d}" ${settings.days === d ? "selected" : ""}>${escapeHtml(t[`days${d}`])}</option>`).join("")}
          </select>
          <label class="toggle"><input type="checkbox" name="widget" ${settings.widget ? "checked" : ""}>${escapeHtml(t.widget)}</label>
          <div class="hint">${escapeHtml(t.widgetHint)}</div>
          <div class="hint">${escapeHtml(t.agendaOff)}</div>
          <div class="label">${escapeHtml(t.rain)}</div>
          <select name="rain">
            <option value="">${escapeHtml(t.rainOff)}</option>
            ${rainSensors.map((r) => `<option value="${escapeHtml(r.id)}" ${settings.rain === r.id ? "selected" : ""}>${escapeHtml(r.name)}</option>`).join("")}
          </select>
          <div class="hint">${escapeHtml(t.rainHint)}</div>
          <div class="error">${escapeHtml(this._agendaError || agenda.error || "")}</div>
          <div class="actions"><button name="save">${escapeHtml(t.save)}</button>
            <span class="status">${saved ? escapeHtml(t.saved) : ""}</span></div>
        </form>
      </ha-card>
      <div class="label">${escapeHtml(t.upcoming)}</div>
      ${upcoming.length
        ? `<ha-card>${upcoming.map((item) => {
            const parts = this._eventParts(item);
            return `<div class="event"><span class="chip ${parts.today ? "today" : ""}">${escapeHtml(parts.day)}</span>
              <span class="time">${escapeHtml(parts.time)}</span>${escapeHtml(item.title)}</div>`;
          }).join("")}</ha-card>`
        : `<div class="empty">${escapeHtml(t.noEvents)}</div>`}`;
    this._agendaEl.querySelector("form").addEventListener("submit", (event) => this._saveAgenda(event));
  }

  // ---- Shell ---------------------------------------------------------------------------------------

  _build() {
    const t = this._t;
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; min-height: 100vh; background: var(--primary-background-color); color: var(--primary-text-color); }
        .toolbar { display: flex; align-items: center; height: 56px; padding: 0 12px; gap: 12px;
          background: var(--app-header-background-color); color: var(--app-header-text-color, white); }
        .toolbar .title { font-size: 20px; }
        .tabs, section { max-width: 560px; margin: 0 auto; padding: 0 16px; box-sizing: border-box; }
        .tabs { display: flex; gap: 8px; padding-top: 16px; }
        .tabs button { flex: 1; }
        section { display: grid; gap: 12px; padding-top: 12px; padding-bottom: 24px; }
        section[hidden] { display: none; }
        ha-card { display: block; padding: 16px; }
        .name { font-size: 18px; font-weight: 500; }
        .status { color: var(--secondary-text-color); margin-top: 4px; flex: 1; }
        .status.live { color: var(--success-color, #43a047); }
        .error { color: var(--error-color); margin-top: 8px; }
        .error:empty { display: none; }
        .actions { display: flex; gap: 8px; margin-top: 12px; }
        .row { display: flex; align-items: center; gap: 12px; }
        .notice-text { font-size: 17px; line-height: 1.4; word-break: break-word; }
        .compose { display: grid; gap: 8px; }
        input, select { font: inherit; padding: 10px 12px; border-radius: 10px; min-width: 0;
          border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
          background: var(--card-background-color, var(--primary-background-color)); color: var(--primary-text-color); }
        button { border: 0; border-radius: 18px; padding: 8px 20px; font: inherit; font-weight: 500; cursor: pointer;
          background: var(--primary-color); color: var(--text-primary-color, white); }
        button.quiet, .tabs button { background: var(--secondary-background-color); color: var(--primary-text-color); }
        .tabs button.active { background: var(--primary-color); color: var(--text-primary-color, white); }
        button.danger { background: var(--error-color); }
        button:disabled { opacity: 0.4; cursor: default; }
        .empty { color: var(--secondary-text-color); text-align: center; padding: 32px 0; }
        .label { font-weight: 500; margin-top: 4px; }
        .checks { display: grid; gap: 6px; }
        .checks.scroll { max-height: 240px; overflow: auto; }
        .checks label { display: flex; align-items: center; gap: 8px; }
        .hint { color: var(--secondary-text-color); font-size: 12px; }
        .toggle { display: flex; align-items: center; gap: 8px; font-weight: 500; }
        .event { display: flex; align-items: center; gap: 10px; padding: 6px 0; }
        ha-card.notice.editing { outline: 2px solid var(--primary-color); }
        .frame-tabs { display: flex; flex-wrap: wrap; gap: 8px; }
        .frame-tabs button.active { background: var(--primary-color); color: var(--text-primary-color, white); }
        .frame-tabs button.on::after { content: ""; display: inline-block; width: 6px; height: 6px; margin-left: 8px;
          border-radius: 50%; background: currentColor; vertical-align: middle; opacity: 0.7; }
        .chip { padding: 2px 10px; border-radius: 999px; font-size: 13px; white-space: nowrap;
          background: var(--secondary-background-color); }
        .chip.today { background: rgba(255, 183, 77, 0.45); }
        .event .time { color: var(--secondary-text-color); font-variant-numeric: tabular-nums; }
      </style>
      <div class="toolbar"><ha-menu-button></ha-menu-button><div class="title">${escapeHtml(t.title)}</div></div>
      <div class="tabs">
        <button class="tab" data-tab="calls">${escapeHtml(t.tabCalls)}</button>
        <button class="tab" data-tab="notices">${escapeHtml(t.tabNotices)}</button>
        <button class="tab" data-tab="agenda">${escapeHtml(t.tabAgenda)}</button>
      </div>
      <section id="calls"></section>
      <section id="notices">
        <ha-card>
          <form class="compose">
            <input name="text" maxlength="140" autocomplete="off" placeholder="${escapeHtml(t.noticePlaceholder)}">
            <div class="frame-tabs" id="notice-frames"></div>
            <select name="duration">
              ${["today", "tomorrow", "hour", "week", "forever"]
                .map((key) => `<option value="${key}">${escapeHtml(t[key])}</option>`)
                .join("")}
            </select>
            <div class="error"></div>
            <div class="actions"><button name="send">${escapeHtml(t.send)}</button>
              <button type="button" name="cancel" class="quiet" data-action="cancel-edit" hidden>${escapeHtml(t.cancel)}</button></div>
          </form>
        </ha-card>
        <div id="notice-list" style="display: grid; gap: 12px"></div>
      </section>
      <section id="agenda"></section>
      <audio autoplay playsinline></audio>`;
    const root = this.shadowRoot;
    this._callsEl = root.getElementById("calls");
    this._noticesEl = root.getElementById("notices");
    this._agendaEl = root.getElementById("agenda");
    this._noticeListEl = root.getElementById("notice-list");
    this._noticeFramesEl = root.getElementById("notice-frames");
    this._noticeForm = root.querySelector("form");
    this._noticeErrorEl = root.querySelector("form .error");
    this._audio = root.querySelector("audio");
    this._menu = root.querySelector("ha-menu-button");
    this._menu.hass = this._hass;
    this._menu.narrow = this._narrow;
    this._noticeForm.addEventListener("submit", (event) => this._sendNotice(event));
    root.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.dataset.tab) return this._selectTab(button.dataset.tab);
      const frame = this._frames.find((f) => f.entry_id === button.dataset.entry);
      if (button.dataset.action === "call" && frame) this._start(frame);
      if (button.dataset.action === "hangup") this._hangup();
      if (button.dataset.action === "mute") this._toggleMute();
      if (button.dataset.action === "delete-notice") this._deleteNotice(button.dataset.id);
      if (button.dataset.action === "edit-notice") this._editNotice(this._notices.find((n) => n.id === button.dataset.id) || null);
      if (button.dataset.action === "cancel-edit") this._editNotice(null);
      if (button.dataset.noticeFrame !== undefined) {
        const id = button.dataset.noticeFrame;
        if (!id) this._noticeFrames.clear(); // "All frames"
        else if (!this._noticeFrames.delete(id)) this._noticeFrames.add(id);
        this._renderNotices();
      }
      if (button.dataset.agendaFrame) {
        this._agendaFrame = button.dataset.agendaFrame;
        this._renderAgenda();
      }
    });
    this._selectTab(this._tab);
  }
}

customElements.define("immich-frame-controller-panel", ImmichFramePanel);
