export type Db = {
  query<Row>(sql: string, params: unknown[]): Promise<{ rows: Row[] }>
}
