export const TANK_HEIGHT_CM = 200;

export function calculateTankFillPercent(distanceCm) {
    if (distanceCm === null || distanceCm === undefined || distanceCm === '') return null;
    const distance = Number(distanceCm);
    if (!Number.isFinite(distance)) return null;
    return Math.max(0, Math.min(100, ((TANK_HEIGHT_CM - distance) / TANK_HEIGHT_CM) * 100));
}
