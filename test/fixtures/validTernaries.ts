export function formatState(ready: boolean, online: boolean): string {
  const status = ready ? "ready" : "waiting";
  return online ? status : "offline";
}
