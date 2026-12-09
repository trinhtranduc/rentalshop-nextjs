/**
 * Capabilities this web client declares to the API in `X-Client-Capabilities` (#1200).
 * The server treats a request without the header as an old client (iOS / Android already installed).
 *
 * Each PR that ships a behaviour adds its token here. `installments` (#1199): this client shows the deposit stages of an order and
 * collects them; the server then adds `installments[]` and the stage payments to its responses. `block-pricing` (#1189): this client
 * shows and edits day-block price tables and sends the price of a BLOCK line for the server to check. `branch-listing` (#1341): this
 * client shows the "Hiện ở chi nhánh" tick, so the server does not list products for it when it creates an order. `no-past-orders`
 * (#1684): this client does not let staff pick a day before today for a new rental, so the server refuses one too (400 PICKUP_DATE_IN_PAST).
 * `items-received` (#1744): this client shows rentals whose items came back while the money is settled later in their own
 * group, so outlet-operations lists them in `itemsReceived` and leaves them out of the return and late lists.
 */
export const CLIENT_CAPABILITIES: readonly string[] = ['block-pricing', 'installments', 'branch-listing', 'no-past-orders', 'items-received'];

export const CLIENT_CAPABILITIES_HEADER = 'X-Client-Capabilities';

/** Header entry to spread into request headers; `{}` while the list is empty. */
export function clientCapabilitiesHeader(
  capabilities: readonly string[] = CLIENT_CAPABILITIES
): Record<string, string> {
  return capabilities.length > 0 ? { [CLIENT_CAPABILITIES_HEADER]: capabilities.join(',') } : {};
}
