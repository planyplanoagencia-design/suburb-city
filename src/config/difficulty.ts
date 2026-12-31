import { Difficulty } from '../types/game';

/**
 * Más difícil = rivales más listos, no tramposos: siempre tardan en reaccionar, su puntería
 * mejora mientras te siguen viendo y solo unos pocos disparan al mismo tiempo.
 */
export interface DifficultyConfig {
  label: string;
  /** Segundos entre verte y el primer tiro */
  reaction: number;
  /** Acierto máximo de cada bala, ya con la mira puesta en ti */
  accuracy: number;
  /** Segundos de seguimiento para llegar a ese acierto */
  settle: number;
  damage: number;
  /** Metros a los que ven */
  view: number;
  /** Cuántos rivales pueden dispararte a la vez */
  shooters: number;
  /** Segundos mínimos entre bombas del bando rival (0 = no lanzan) */
  bombEvery: number;
  /** Protección por turno: 0 nada, 1 chaleco, 2 chaleco y casco */
  armor: readonly number[];
  aimAssist: number;
  /** Metros a los que se lee el nombre de un rival */
  enemyTags: number;
  /** true: el minimapa muestra siempre a los rivales; false: solo cuando disparan */
  radar: boolean;
  /** 0 a 1: con qué frecuencia pelean desde cobertura, se agachan al oír pasar una bala y cambian de sitio */
  tactics: number;
  /** Cuántos rodean al mismo tiempo mientras los demás te entretienen */
  flankers: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  facil: {
    label: 'Fácil', reaction: 1.0, accuracy: 0.34, settle: 2.4, damage: 0.75, view: 40, shooters: 2,
    bombEvery: 0, armor: [0], aimAssist: 1, enemyTags: 45, radar: true, tactics: 0.15, flankers: 0,
  },
  dificil: {
    label: 'Difícil', reaction: 0.55, accuracy: 0.52, settle: 1.6, damage: 1, view: 62, shooters: 3,
    bombEvery: 13, armor: [0, 1, 0, 2], aimAssist: 0.55, enemyTags: 18, radar: false, tactics: 0.7, flankers: 1,
  },
  leyenda: {
    label: 'Leyenda', reaction: 0.34, accuracy: 0.66, settle: 1.1, damage: 1.2, view: 78, shooters: 4,
    bombEvery: 8, armor: [1, 2], aimAssist: 0.2, enemyTags: 10, radar: false, tactics: 1, flankers: 2,
  },
};

export const DEFAULT_DIFFICULTY: Difficulty = 'dificil';
