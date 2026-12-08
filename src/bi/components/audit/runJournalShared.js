import api from "../../api";

/** Latest Projects run (excluding v1 import) — reread the journal when idle. */
export function pickJournalRunId(data, liveId) {
  if (liveId) return liveId;
  if (data?.active_run_id) return data.active_run_id;
  for (const row of data?.items || []) {
    const id = row.id || row._id;
    if (!id || id === "v1") continue;
    if ((row.mode || row.kind) === "import") continue;
    return id;
  }
  return null;
}

export async function downloadRunJournal(runId) {
  const { data } = await api.get(`/projects/runs/${runId}/journal`, {
    params: { format: "txt" },
    responseType: "blob",
  });
  const blob = data instanceof Blob ? data : new Blob([data], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `run-${runId}-journal.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
