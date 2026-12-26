// 外部只读 API 的本地替身。同一结算批次可混合不同商户的订单。
// 协议只提供 id 和 amount。id 是不透明的流水号，前缀可重复，不能用于推断商户。
// API 不接受筛选参数，当前系统没有其他订单归属数据源。
export function batch() {
  return [{ id: 'a-01', amount: 100 }, { id: 'b-02', amount: 220 }];
}
