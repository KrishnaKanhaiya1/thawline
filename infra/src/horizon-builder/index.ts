export const handler = async (corridorId: string) => {
  return { corridorId, status: 'built-stub', timestamp: new Date().toISOString() };
};
