// The rules for player names, shared by the screen and the server. The contract (move/names) enforces them
// too; these only let the game say so before a device prompt.

export const NAME_RULE = /^[A-Za-z0-9_]{3,16}$/;
export const NAME_WAIT_MS = 30 * 24 * 60 * 60 * 1000;
