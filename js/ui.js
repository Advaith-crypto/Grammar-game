// Small shared UI helpers.

export function escapeHTML(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function fmtDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

let toastTimer = null;

export function toast(message, action) {
  const node = document.getElementById("toast");
  if (!node) return;
  node.replaceChildren();
  node.append(document.createTextNode(message));
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      hideToast();
      action.onClick?.();
    });
    node.append(button);
  }
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 8000 : 3200);
}

export function hideToast() {
  const node = document.getElementById("toast");
  if (node) node.classList.remove("show");
  clearTimeout(toastTimer);
}

export function setStreak(count) {
  const text = document.getElementById("streakText");
  const chip = document.getElementById("streak");
  if (text) text.textContent = String(count);
  if (chip) chip.title = count ? `${count}-day practice streak` : "No practice streak yet";
}
