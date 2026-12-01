(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.getAgendaMeetingStatus = api.getAgendaMeetingStatus;
  root.syncAgendaMeetingStatuses = api.syncAgendaMeetingStatuses;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  function buildAgendaDateTime(dateStr, timeStr) {
    if (!dateStr) return null;
    const normalizedTime = String(timeStr || '00:00').trim() || '00:00';
    const timestamp = new Date(`${dateStr}T${normalizedTime}`);
    return Number.isFinite(timestamp.getTime()) ? timestamp : null;
  }

  function getAgendaMeetingStatus(meeting, now = new Date()) {
    const status = String(meeting?.status || 'Agendada').trim() || 'Agendada';
    if (status === 'Cancelada' || status === 'Realizada') return status;

    const scheduledAt = buildAgendaDateTime(meeting?.data, meeting?.hora);
    if (!scheduledAt) return status;

    return scheduledAt <= now ? 'Realizada' : status;
  }

  function syncAgendaMeetingStatuses(meetings, now = new Date()) {
    if (!Array.isArray(meetings)) return [];
    return meetings.map((meeting) => {
      if (!meeting || typeof meeting !== 'object') return meeting;
      const nextStatus = getAgendaMeetingStatus(meeting, now);
      return nextStatus === meeting.status ? meeting : { ...meeting, status: nextStatus };
    });
  }

  return {
    buildAgendaDateTime,
    getAgendaMeetingStatus,
    syncAgendaMeetingStatuses,
  };
});
