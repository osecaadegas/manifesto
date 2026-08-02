export type Role = "gestor" | "funcionario" | "prestador";

export function canManageUsers(role: Role) {
  return role === "gestor";
}
export function canValidateTasks(role: Role) {
  return role === "gestor";
}
