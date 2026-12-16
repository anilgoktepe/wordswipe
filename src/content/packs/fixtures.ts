// ─── Fixture packs (Phase 2) — TESTS AND THE QA LAB ONLY ─────────────────────
//
// Never imported by app code, so never in a release bundle: the test suites
// and the untracked QA lab entry import this file and register the packs with
// registerPack(pack, { allowFixture: true }).  The registry refuses them
// otherwise.
//
// 36 senses per language, hand-written by the WordSwipe engineering team for
// testing.  Not language-reviewed, not release content (status 'fixture').
// Chosen to exercise the language rules:
//   • per-language conflicts: house/home are one meaning in Turkish ('ev')
//     but two in every pack here; time/weather share 'tiempo' (es), 'tempo'
//     (pt-BR) and 'temps' (fr) but not in German (Zeit / Wetter);
//     moon/month share Turkish 'ay' but nothing here
//   • characters: ñ á ú (es), ã ç ê (pt-BR), è é ê œ (fr), ä ö ü ß (de)
//   • long text: German capitalised nouns, multi-word meanings
//     ('medio ambiente'), long example translations
//   • partial packs: only 3 senses carry an example translation; the rest
//     must show none (never a Turkish or invented one)

import { CORE } from '../core';
import type { LanguagePack } from '../types';

const SOURCE = {
  name: 'WordSwipe engineering test fixture (not language-reviewed)',
  licence: 'test-only, not for release',
  licenceStatus: 'unverified' as const,
};

export const FIXTURE_ES: LanguagePack = {
  format: 1,
  lang: 'es',
  packVersion: 'es-fixture.1',
  coreVersion: CORE.coreVersion,
  status: 'fixture',
  source: SOURCE,
  translations: [
    { senseId: 's2', meaning: 'libro', exampleTranslation: 'Ella lee un libro cada noche antes de dormirse.' },
    { senseId: 's3', meaning: 'agua' },
    { senseId: 's5', meaning: 'amigo' },
    { senseId: 's6', meaning: 'casa', exampleTranslation: 'Se mudaron a una casa nueva en una zona tranquila de la ciudad.' },
    { senseId: 's100', meaning: 'hogar' },
    { senseId: 's7', meaning: 'coche' },
    { senseId: 's8', meaning: 'perro', exampleTranslation: 'A mi perro le encanta correr y jugar en el parque todas las tardes.' },
    { senseId: 's10', meaning: 'manzana' },
    { senseId: 's11', meaning: 'puerta' },
    { senseId: 's12', meaning: 'ventana' },
    { senseId: 's15', meaning: 'escuela' },
    { senseId: 's16', meaning: 'profesor' },
    { senseId: 's19', meaning: 'pan' },
    { senseId: 's23', meaning: 'sol' },
    { senseId: 's24', meaning: 'luna' },
    { senseId: 's54', meaning: 'mes' },
    { senseId: 's25', meaning: 'árbol' },
    { senseId: 's28', meaning: 'ciudad' },
    { senseId: 's30', meaning: 'familia' },
    { senseId: 's38', meaning: 'día' },
    { senseId: 's39', meaning: 'noche' },
    { senseId: 's52', meaning: 'tiempo' },
    { senseId: 's504', meaning: 'tiempo' },
    { senseId: 's53', meaning: 'año' },
    { senseId: 's575', meaning: 'niño' },
    { senseId: 's848', meaning: 'calle' },
    { senseId: 's810', meaning: 'corazón' },
    { senseId: 's72', meaning: 'feliz' },
    { senseId: 's899', meaning: 'hermoso' },
    { senseId: 's127', meaning: 'oportunidad' },
    { senseId: 's130', meaning: 'conocimiento' },
    { senseId: 's136', meaning: 'medio ambiente' },
    { senseId: 's629', meaning: 'gobierno' },
    { senseId: 's131', meaning: 'relación' },
    { senseId: 's351', meaning: 'alojamiento' },
    { senseId: 's749', meaning: 'desarrollo' },
  ],
};

export const FIXTURE_PT_BR: LanguagePack = {
  format: 1,
  lang: 'pt-BR',
  packVersion: 'pt-BR-fixture.1',
  coreVersion: CORE.coreVersion,
  status: 'fixture',
  source: SOURCE,
  translations: [
    { senseId: 's2', meaning: 'livro', exampleTranslation: 'Ela lê um livro todas as noites antes de dormir.' },
    { senseId: 's3', meaning: 'água' },
    { senseId: 's5', meaning: 'amigo' },
    { senseId: 's6', meaning: 'casa', exampleTranslation: 'Eles se mudaram para uma casa nova em uma parte tranquila da cidade.' },
    { senseId: 's100', meaning: 'lar' },
    { senseId: 's7', meaning: 'carro' },
    { senseId: 's8', meaning: 'cachorro', exampleTranslation: 'Meu cachorro adora correr e brincar no parque todas as tardes.' },
    { senseId: 's10', meaning: 'maçã' },
    { senseId: 's11', meaning: 'porta' },
    { senseId: 's12', meaning: 'janela' },
    { senseId: 's15', meaning: 'escola' },
    { senseId: 's16', meaning: 'professor' },
    { senseId: 's19', meaning: 'pão' },
    { senseId: 's23', meaning: 'sol' },
    { senseId: 's24', meaning: 'lua' },
    { senseId: 's54', meaning: 'mês' },
    { senseId: 's25', meaning: 'árvore' },
    { senseId: 's28', meaning: 'cidade' },
    { senseId: 's30', meaning: 'família' },
    { senseId: 's38', meaning: 'dia' },
    { senseId: 's39', meaning: 'noite' },
    { senseId: 's52', meaning: 'tempo' },
    { senseId: 's504', meaning: 'tempo' },
    { senseId: 's53', meaning: 'ano' },
    { senseId: 's575', meaning: 'criança' },
    { senseId: 's848', meaning: 'rua' },
    { senseId: 's810', meaning: 'coração' },
    { senseId: 's72', meaning: 'feliz' },
    { senseId: 's899', meaning: 'bonito' },
    { senseId: 's127', meaning: 'oportunidade' },
    { senseId: 's130', meaning: 'conhecimento' },
    { senseId: 's136', meaning: 'meio ambiente' },
    { senseId: 's629', meaning: 'governo' },
    { senseId: 's131', meaning: 'relacionamento' },
    { senseId: 's351', meaning: 'hospedagem' },
    { senseId: 's749', meaning: 'desenvolvimento' },
  ],
};

export const FIXTURE_FR: LanguagePack = {
  format: 1,
  lang: 'fr',
  packVersion: 'fr-fixture.1',
  coreVersion: CORE.coreVersion,
  status: 'fixture',
  source: SOURCE,
  translations: [
    { senseId: 's2', meaning: 'livre', exampleTranslation: "Elle lit un livre chaque soir avant de s'endormir." },
    { senseId: 's3', meaning: 'eau' },
    { senseId: 's5', meaning: 'ami' },
    { senseId: 's6', meaning: 'maison', exampleTranslation: 'Ils ont emménagé dans une nouvelle maison dans un quartier calme de la ville.' },
    { senseId: 's100', meaning: 'foyer' },
    { senseId: 's7', meaning: 'voiture' },
    { senseId: 's8', meaning: 'chien', exampleTranslation: 'Mon chien adore courir et jouer au parc tous les après-midi.' },
    { senseId: 's10', meaning: 'pomme' },
    { senseId: 's11', meaning: 'porte' },
    { senseId: 's12', meaning: 'fenêtre' },
    { senseId: 's15', meaning: 'école' },
    { senseId: 's16', meaning: 'enseignant' },
    { senseId: 's19', meaning: 'pain' },
    { senseId: 's23', meaning: 'soleil' },
    { senseId: 's24', meaning: 'lune' },
    { senseId: 's54', meaning: 'mois' },
    { senseId: 's25', meaning: 'arbre' },
    { senseId: 's28', meaning: 'ville' },
    { senseId: 's30', meaning: 'famille' },
    { senseId: 's38', meaning: 'jour' },
    { senseId: 's39', meaning: 'nuit' },
    { senseId: 's52', meaning: 'temps' },
    { senseId: 's504', meaning: 'temps' },
    { senseId: 's53', meaning: 'année' },
    { senseId: 's575', meaning: 'enfant' },
    { senseId: 's848', meaning: 'rue' },
    { senseId: 's810', meaning: 'cœur' },
    { senseId: 's72', meaning: 'heureux' },
    { senseId: 's899', meaning: 'beau' },
    { senseId: 's127', meaning: 'occasion' },
    { senseId: 's130', meaning: 'connaissance' },
    { senseId: 's136', meaning: 'environnement' },
    { senseId: 's629', meaning: 'gouvernement' },
    { senseId: 's131', meaning: 'relation' },
    { senseId: 's351', meaning: 'hébergement' },
    { senseId: 's749', meaning: 'développement' },
  ],
};

export const FIXTURE_DE: LanguagePack = {
  format: 1,
  lang: 'de',
  packVersion: 'de-fixture.1',
  coreVersion: CORE.coreVersion,
  status: 'fixture',
  source: SOURCE,
  translations: [
    { senseId: 's2', meaning: 'Buch', exampleTranslation: 'Sie liest jeden Abend ein Buch, bevor sie schlafen geht.' },
    { senseId: 's3', meaning: 'Wasser' },
    { senseId: 's5', meaning: 'Freund' },
    { senseId: 's6', meaning: 'Haus', exampleTranslation: 'Sie sind in ein neues Haus in einem ruhigen Teil der Stadt gezogen.' },
    { senseId: 's100', meaning: 'Zuhause' },
    { senseId: 's7', meaning: 'Auto' },
    { senseId: 's8', meaning: 'Hund', exampleTranslation: 'Mein Hund liebt es, jeden Nachmittag im Park zu rennen und zu spielen.' },
    { senseId: 's10', meaning: 'Apfel' },
    { senseId: 's11', meaning: 'Tür' },
    { senseId: 's12', meaning: 'Fenster' },
    { senseId: 's15', meaning: 'Schule' },
    { senseId: 's16', meaning: 'Lehrer' },
    { senseId: 's19', meaning: 'Brot' },
    { senseId: 's23', meaning: 'Sonne' },
    { senseId: 's24', meaning: 'Mond' },
    { senseId: 's54', meaning: 'Monat' },
    { senseId: 's25', meaning: 'Baum' },
    { senseId: 's28', meaning: 'Stadt' },
    { senseId: 's30', meaning: 'Familie' },
    { senseId: 's38', meaning: 'Tag' },
    { senseId: 's39', meaning: 'Nacht' },
    { senseId: 's52', meaning: 'Zeit' },
    { senseId: 's504', meaning: 'Wetter' },
    { senseId: 's53', meaning: 'Jahr' },
    { senseId: 's575', meaning: 'Kind' },
    { senseId: 's848', meaning: 'Straße' },
    { senseId: 's810', meaning: 'Herz' },
    { senseId: 's72', meaning: 'glücklich' },
    { senseId: 's899', meaning: 'schön' },
    { senseId: 's127', meaning: 'Gelegenheit' },
    { senseId: 's130', meaning: 'Wissen' },
    { senseId: 's136', meaning: 'Umwelt' },
    { senseId: 's629', meaning: 'Regierung' },
    { senseId: 's131', meaning: 'Beziehung' },
    { senseId: 's351', meaning: 'Unterkunft' },
    { senseId: 's749', meaning: 'Entwicklung' },
  ],
};

export const FIXTURE_PACKS: readonly LanguagePack[] = [FIXTURE_ES, FIXTURE_PT_BR, FIXTURE_FR, FIXTURE_DE];
