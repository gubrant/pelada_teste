export type SportType = 'futsal' | 'society' | 'campo';

export type SkillKey = 'habilidade' | 'preparoFisico' | 'defesa' | 'ataque' | 'chute';

export const PLAYER_SKILL_LABELS: Record<SkillKey, string> = {
  habilidade: 'Drible',
  preparoFisico: 'Condicionamento Físico',
  defesa: 'Capacidade de defesa',
  ataque: 'Capacidade de ataque',
  chute: 'Potência do chute',
};

export const PLAYER_SKILL_FIELDS: { key: SkillKey; label: string }[] = [
  { key: 'habilidade', label: PLAYER_SKILL_LABELS.habilidade },
  { key: 'preparoFisico', label: PLAYER_SKILL_LABELS.preparoFisico },
  { key: 'defesa', label: PLAYER_SKILL_LABELS.defesa },
  { key: 'ataque', label: PLAYER_SKILL_LABELS.ataque },
  { key: 'chute', label: PLAYER_SKILL_LABELS.chute },
];

export interface SportDefinition {
  id: SportType;
  label: string;
  shortLabel: string;
  venueLabel: string;
  venuePlaceholder: string;
  defaultPlayersPerTeam: number;
  minPlayersPerTeam: number;
  maxPlayersPerTeam: number;
  positions: string[];
  defaultPosition: string;
  playStyles: string[];
  defaultPlayStyle: string;
  skillLabels: Record<SkillKey, string>;
}

export const SPORT_CONFIGS: Record<SportType, SportDefinition> = {
  futsal: {
    id: 'futsal',
    label: 'Futsal',
    shortLabel: 'Futsal',
    venueLabel: 'Quadra',
    venuePlaceholder: 'ex: Ginásio Arena Sul — Quadra 1',
    defaultPlayersPerTeam: 5,
    minPlayersPerTeam: 3,
    maxPlayersPerTeam: 7,
    positions: ['Goleiro', 'Fixo', 'Ala Esquerdo', 'Ala Direito', 'Pivô'],
    defaultPosition: 'Ala Direito',
    playStyles: [
      'Ala veloz / 1x1',
      'Pivô de referência',
      'Fixo marcador',
      'Armador de quadra',
      'Goleiro / Saída com os pés',
    ],
    defaultPlayStyle: 'Ala veloz / 1x1',
    skillLabels: { ...PLAYER_SKILL_LABELS },
  },
  society: {
    id: 'society',
    label: 'Futebol Society',
    shortLabel: 'Society',
    venueLabel: 'Campo Sintético',
    venuePlaceholder: 'ex: Arena Society — Campo 2',
    defaultPlayersPerTeam: 7,
    minPlayersPerTeam: 5,
    maxPlayersPerTeam: 9,
    positions: [
      'Goleiro',
      'Zagueiro',
      'Ala Direito',
      'Ala Esquerdo',
      'Meio-Campo',
      'Atacante',
    ],
    defaultPosition: 'Meio-Campo',
    playStyles: [
      'Box-to-box (ida e volta)',
      'Armador central',
      'Ponta de velocidade',
      'Zagueiro de cobertura',
      'Goleiro seguro',
    ],
    defaultPlayStyle: 'Box-to-box (ida e volta)',
    skillLabels: { ...PLAYER_SKILL_LABELS },
  },
  campo: {
    id: 'campo',
    label: 'Futebol de Campo',
    shortLabel: 'Campo',
    venueLabel: 'Campo',
    venuePlaceholder: 'ex: Estádio Municipal / Clube Campo Grande',
    defaultPlayersPerTeam: 11,
    minPlayersPerTeam: 7,
    maxPlayersPerTeam: 11,
    positions: [
      'Goleiro',
      'Zagueiro',
      'Lateral Direito',
      'Lateral Esquerdo',
      'Volante',
      'Meia',
      'Ponta',
      'Centroavante',
    ],
    defaultPosition: 'Meia',
    playStyles: [
      'Armador / Passe longo',
      'Velocidade em profundidade',
      'Cabeceio e presença de área',
      'Primeiro volante marcador',
      'Lateral apoiador',
    ],
    defaultPlayStyle: 'Armador / Passe longo',
    skillLabels: { ...PLAYER_SKILL_LABELS },
  },
};

export const SPORT_TYPES: SportType[] = ['futsal', 'society', 'campo'];

export function getSportConfig(sportType?: SportType | string): SportDefinition {
  if (sportType === 'society' || sportType === 'campo' || sportType === 'futsal') {
    return SPORT_CONFIGS[sportType];
  }
  return SPORT_CONFIGS.futsal;
}

export function isValidSportType(value: unknown): value is SportType {
  return value === 'futsal' || value === 'society' || value === 'campo';
}
