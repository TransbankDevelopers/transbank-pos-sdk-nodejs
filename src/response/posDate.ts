export type PosDate = {
    raw: string;
    iso: string | null;
};

const DATE = /^(\d{2})(\d{2})(?!0000)(\d{4})$/;
const DATE_TIME = /^(\d{8})(\d{2})(\d{2})(\d{2})$/;

const isoDateOf = (raw: string): string | null => {
    const [, day, month, year] = DATE.exec(raw) ?? [];
    const iso = `${year}-${month}-${day}`;
    const date = new Date(`${iso}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso)
        ? iso
        : null;
};

const isoDateTimeOf = (raw: string): string | null => {
    const [, date = "", hours, minutes, seconds] = DATE_TIME.exec(raw) ?? [];
    const isoDate = isoDateOf(date);

    if (
        isoDate === null ||
        Number(hours) > 23 ||
        Number(minutes) > 59 ||
        Number(seconds) > 59
    ) {
        return null;
    }

    return `${isoDate}T${hours}:${minutes}:${seconds}`;
};

export const dateOf = (raw: string): PosDate => ({ raw, iso: isoDateOf(raw) });

export const dateTimeOf = (raw: string): PosDate => ({
    raw,
    iso: isoDateTimeOf(raw)
});
