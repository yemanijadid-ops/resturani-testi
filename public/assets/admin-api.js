/* api مدیر — هر تابع یک RPC سمت سرور است و سرور نقش «admin» را چک می‌کند. */
const api = (() => {
  const auth = SB.adminAuth();
  const call = (name, args) => auth.rpc(name, args);
  return {
    login: (role, secret) => auth.signIn("admin", secret),
    logout: () => auth.signOut(),
    hasSession: () => auth.has(),
    getMenu: () => call("a_get_menu"),
    updateItem: (id, patch) => call("a_update_item", { p_id: id, p_patch: patch }),
    createItem: (item) => call("a_create_item", { p_item: item }),
    deleteItem: (id) => call("a_delete_item", { p_id: id }),
    getSalesStats: () => call("a_sales_stats"),
    getSummary: () => call("a_summary"),
    listTables: () => call("a_list_tables"),
    createTable: ({ number, label, qrImage }) => call("a_create_table", { p_number: Number(number), p_label: label || "", p_qr: qrImage || null }),
    updateTable: (id, patch) => call("a_update_table", { p_id: id, p_patch: patch }),
    rotateTableKey: (id) => call("a_rotate_table_key", { p_id: id }),
    deleteTable: (id) => call("a_delete_table", { p_id: id })
  };
})();
