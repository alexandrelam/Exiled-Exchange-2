import { contextBridge, ipcRenderer } from "electron";

// A physical click on the selection surface authorizes a single item copy.
// Keep the copy command off the app's shared WebSocket transport.
let click: { x: number; y: number } | undefined;
window.addEventListener(
  "click",
  (event) => {
    if (
      event.isTrusted &&
      event.button === 0 &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      event.target instanceof HTMLElement &&
      event.target.hasAttribute("data-batch-select")
    ) {
      click = { x: event.screenX, y: event.screenY };
      setTimeout(() => {
        click = undefined;
      }, 0);
    }
  },
  true,
);

contextBridge.exposeInMainWorld("copyBatchItem", () => {
  const point = click;
  click = undefined;
  if (!point) return Promise.resolve("");
  return ipcRenderer.invoke("batch:copy", point);
});
