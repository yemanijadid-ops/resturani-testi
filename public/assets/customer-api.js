/* api مشتری — همان رابط نسخه‌ی تمپلیت، ولی با سرور واقعی. قیمت‌ها همیشه از سرور می‌آیند. */
const api = {
  getMenu: () => SB.rpc("pub_get_menu"),
  verifyTable: async (number, key) => {
    const n = Number(number);
    if (!Number.isInteger(n) || typeof key !== "string" || key.length < 8 || key.length > 100) return { ok: false };
    try { return await SB.rpc("pub_verify_table", { p_number: n, p_key: key }); } catch (_) { return { ok: false }; }
  },
  createOrder: ({ tableNumber, tableKey, customerName, items, note, clientRequestId }) =>
    SB.rpc("pub_create_order", {
      p_table: Number(tableNumber), p_key: tableKey, p_name: customerName || "",
      p_items: items, p_note: note || "", p_request_id: clientRequestId
    }),
  startPayment: (orderId) => SB.startPayment(orderId),
  getOrder: (orderId) => SB.rpc("pub_get_order", { p_id: orderId })
};
