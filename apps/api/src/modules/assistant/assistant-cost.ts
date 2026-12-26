function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Only explicit, exact model rates can turn tokens into an estimate. */
export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  rawRates: string | undefined,
): number | undefined {
  if (
    !rawRates ||
    !Number.isSafeInteger(inputTokens) ||
    inputTokens < 0 ||
    !Number.isSafeInteger(outputTokens) ||
    outputTokens < 0
  )
    return undefined;
  let rates: unknown;
  try {
    rates = JSON.parse(rawRates);
  } catch {
    return undefined;
  }
  if (!isRecord(rates) || !Object.hasOwn(rates, model)) return undefined;
  const rate = rates[model];
  if (!isRecord(rate) || !isPrice(rate.input) || !isPrice(rate.output)) {
    return undefined;
  }
  const usd =
    (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000;
  return Number.isFinite(usd) ? usd : undefined;
}
