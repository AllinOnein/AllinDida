export function isValid(variable: unknown) {
	if (variable == null || variable === 'undefined') {
		return false;
	}
	if (Array.isArray(variable)) {
		return variable.length > 0;
	}
	if (typeof variable === 'string') {
		return variable.length > 0;
	}
	if (typeof variable === 'number') {
		return Number.isFinite(variable);
	}
	if (typeof variable === 'object') {
		return Object.keys(variable).length !== 0;
	}
	return true;
}
