/*
 * Paired ink colors, ordered around the wheel. Both sides are bright enough to stand out as accents, but keep
 * at least 4.5:1 contrast for small labels against the normal and selected surfaces in their theme.
 */
const PALETTE = [
	["#a00053", "#ff91c4"],
	["#a51421", "#ff9b96"],
	["#973900", "#ffad78"],
	["#775100", "#ffcd61"],
	["#006024", "#76e995"],
	["#006044", "#65e6b5"],
	["#005d60", "#61e4e6"],
	["#005884", "#7bd8ff"],
	["#174ab6", "#9abaff"],
	["#4d32b5", "#bcafff"],
	["#7020a0", "#d8a0ff"],
	["#8d1877", "#f69aeb"],
] as const;

/* The part before the slash picks one color pair, so a project and all its threads still match. */
function pairOf({ name }: { name: string }) {
	let hash = 2166136261;
	for (const char of name.split("/")[0]!) {
		hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
	}
	const hue = (hash >>> 0) % 360;
	return PALETTE[Math.floor((hue * PALETTE.length) / 360)]!;
}

export function projectColor({ name }: { name: string }): string {
	const [light, dark] = pairOf({ name });
	return `light-dark(${light}, ${dark})`;
}

/*
 * The text over a fill of that color: white or black, whichever stands out more against the fill itself (WCAG's
 * relative luminance). One of the two always has at least 4.5:1.
 */
export function textOnProjectColor({ name }: { name: string }): string {
	const [light, dark] = pairOf({ name }).map((fill) => {
		const [red, green, blue] = [1, 3, 5].map((at) => {
			const part = Number.parseInt(fill.slice(at, at + 2), 16) / 255;
			return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
		});
		const luminance = 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
		return 1.05 / (luminance + 0.05) > (luminance + 0.05) / 0.05 ? "#ffffff" : "#000000";
	});
	return `light-dark(${light}, ${dark})`;
}
