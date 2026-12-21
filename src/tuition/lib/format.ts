const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const formatNumber = (n: number) => number.format(n);
export const formatCredits = (n: number) => `${number.format(n)} credit${n === 1 ? "" : "s"}`;
/** The no-break space keeps "Tk." on the same line as its amount. */
export const formatTaka = (n: number) => `Tk.\u00a0${number.format(n)}`;

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/** Today's ISO date in Dhaka, wherever the browser is. */
export const todayInDhaka = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
