// Shared, dependency-free validation primitives used by API validators and CLI
// scripts.
export const EMAIL_MAX_LENGTH = 190;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NAME_REGEX = /^[\p{L}\p{M}\s'.-]+$/u;
export const PHONE_REGEX = /^[0-9+()\-\s.]*$/;
