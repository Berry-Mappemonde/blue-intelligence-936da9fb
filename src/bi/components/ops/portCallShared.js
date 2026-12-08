export function reasonText(copy, reason) {
  if (!reason) return "";
  if (copy.reasons?.[reason]) return copy.reasons[reason];
  // A relay error status (http_502, http_429…) is not a sentence: say what it means.
  const status = /^http_(\d{3})$/i.exec(String(reason).trim());
  if (status) {
    const template = copy.reasons?.http_status;
    if (template) return template.replace("{status}", status[1]);
    // Fallback if i18n key is missing (should not happen, but safe guard)
    return `The source is not answering right now (error ${status[1]}). Try again in a few minutes.`;
  }
  return String(reason);
}
