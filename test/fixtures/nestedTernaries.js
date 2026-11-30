export const nestedCondition = (ready, online, cached) =>
  (online ? ready : cached) ? "show" : "hide";
export const nestedConsequent = (ready, cached) =>
  ready ? (cached ? "cached" : "fresh") : "waiting";
export const nestedAlternate = (ready, cached) => (ready ? "fresh" : cached ? "cached" : "waiting");
