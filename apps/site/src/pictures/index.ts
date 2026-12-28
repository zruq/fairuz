import type { ImageMetadata } from 'astro';
import astronomer from './astronomer.jpg';
import babel from './babel.jpg';
import buffalo from './buffalo.jpg';
import chair from './chair.jpg';
import clock from './clock.jpg';
import curiosity from './curiosity.jpg';
import emirPhone from './emir-phone.jpg';
import emir from './emir.jpg';
import euclid from './euclid.jpg';
import fragonard from './fragonard.jpg';
import letter from './letter.jpg';
import nobleman from './nobleman.jpg';
import school from './school.jpg';
import schoolmistress from './schoolmistress.jpg';
import scroll from './scroll.jpg';
import shelvesPhone from './shelves-phone.jpg';
import shelves from './shelves.jpg';
import student from './student.jpg';

export interface Painting {
  src: ImageMetadata;
  /** Another cut of it, for `PHONE`. */
  phone?: ImageMetadata;
  /** Its average color, which is there before the picture is. */
  ground: string;
  /** At the museum that has it, or where the file is from. */
  href?: string;
}

export const PAINTINGS = {
  fragonard: {
    src: fragonard,
    ground: '#775e42',
    href: 'https://www.nga.gov/artworks/46303-young-girl-reading',
  },
  scroll: {
    src: scroll,
    ground: '#b19b80',
    href: 'https://www.metmuseum.org/art/collection/search/40516',
  },
  euclid: {
    src: euclid,
    ground: '#907367',
    href: 'https://www.museivaticani.va/content/museivaticani/en/collezioni/musei/stanze-di-raffaello/stanza-della-segnatura/scuola-di-atene.html',
  },
  buffalo: {
    src: buffalo,
    ground: '#c8b697',
    href: 'https://www.metmuseum.org/art/collection/search/54327',
  },
  astronomer: {
    src: astronomer,
    ground: '#3d3a24',
    href: 'https://commons.wikimedia.org/wiki/File:Johannes_Vermeer_-_The_Astronomer_-_1668.jpg',
  },
  babel: {
    src: babel,
    ground: '#978964',
    href: 'https://www.khm.at/en/artworks/the-tower-of-babel-323',
  },
  clock: {
    src: clock,
    ground: '#bea080',
    href: 'https://www.metmuseum.org/art/collection/search/451402',
  },
  shelves: {
    src: shelves,
    phone: shelvesPhone,
    ground: '#554133',
    href: 'https://clevelandart.org/art/2011.37',
  },
  school: {
    src: school,
    ground: '#978277',
    href: 'https://www.metmuseum.org/art/collection/search/446603',
  },
  emir: {
    src: emir,
    phone: emirPhone,
    ground: '#747562',
    href: 'https://www.louvreabudhabi.ae/en/whats-online/art-from-home/hamdi',
  },
  chair: {
    src: chair,
    ground: '#5f5a36',
    href: 'https://www.vangoghmuseum.nl/en/collection/s0048V1962',
  },
  student: {
    src: student,
    ground: '#1b1a14',
    href: 'https://commons.wikimedia.org/wiki/File:The_Sleeping_Student_(Constantin_Verhout)_-_Nationalmuseum_-_17680.tif',
  },
  nobleman: {
    src: nobleman,
    ground: '#bb9d7e',
    href: 'https://www.metmuseum.org/art/collection/search/456968',
  },
  schoolmistress: {
    src: schoolmistress,
    ground: '#5e5039',
    href: 'https://purl.org/nga/collection/artobject/98',
  },
  curiosity: {
    src: curiosity,
    ground: '#413d39',
    href: 'https://www.metmuseum.org/art/collection/search/435714',
  },
  letter: {
    src: letter,
    ground: '#8d8983',
    href: 'https://www.artic.edu/artworks/13508',
  },
} satisfies Record<string, Painting>;
export type PaintingName = keyof typeof PAINTINGS;
