// Package auth holds the role matrix, session tokens, passwords and public-link tokens.
package auth

import "slices"

// Roles known to the system.
const (
	RoleZootech  = "zootech"
	RoleVet      = "vet"
	RoleOperator = "operator"
	RoleManager  = "manager"
	RoleAdmin    = "admin"
)

// Permissions is the server-side role matrix. Hiding UI elements is not access control;
// every protected route checks this table.
var Permissions = map[string][]string{
	RoleZootech: {
		"registry:write", "repro:read", "repro:write", "calvings:write", "milk:write",
		"vet:read", "vet:withhold", "movements:write", "disposal:read",
		"imports:read", "imports:write", "groups:write",
	},
	RoleVet: {
		"repro:read", "vet:read", "vet:write", "vet:withhold", "disposal:read",
		"imports:read", "imports:write",
	},
	RoleOperator: {
		"calvings:write", "vet:withhold", "movements:write",
	},
	RoleManager: {
		"repro:read", "vet:read", "vet:withhold", "disposal:read", "disposal:write",
		"imports:read", "users:write", "audit:read", "registry:write", "groups:write",
	},
	RoleAdmin: {
		"registry:write", "repro:read", "repro:write", "calvings:write", "milk:write",
		"vet:read", "vet:write", "vet:withhold", "movements:write",
		"disposal:read", "disposal:write", "imports:read", "imports:write",
		"users:write", "audit:read", "groups:write",
	},
}

// Can reports whether the role has the permission.
func Can(role, permission string) bool {
	return slices.Contains(Permissions[role], permission)
}

// ValidRole reports whether role is one of the known roles.
func ValidRole(role string) bool {
	_, ok := Permissions[role]
	return ok
}
