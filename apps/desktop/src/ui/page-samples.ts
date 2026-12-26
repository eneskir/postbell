import type { StartLook } from "../core/page-look.ts";
import type { PagePhoto } from "../core/page-layout.ts";
import type { Page } from "../core/pages.ts";
import photoNight from "./assets/pages/photo-night.webp";
import photoHorses from "./assets/pages/photo-horses.webp";
import photoRain from "./assets/pages/photo-rain.webp";
import posterMaracaibo from "./assets/pages/poster-maracaibo.webp";
import posterRotterdam from "./assets/pages/poster-rotterdam.webp";
import posterStockholm from "./assets/pages/poster-stockholm.webp";
import posterLisbon from "./assets/pages/poster-lisbon.webp";
import bookBear from "./assets/pages/book-bear.webp";
import bookJackal from "./assets/pages/book-jackal.webp";
import bookFrog from "./assets/pages/book-frog.webp";
import bookBoar from "./assets/pages/book-boar.webp";

// The files are smaller than the photos were: `width` and `height` are the photo's own, which its place on a page follows.
export type SamplePhoto = PagePhoto & { readonly url: string };
export type Sample = { readonly photos: Readonly<Record<string, SamplePhoto>>; readonly pages: readonly Page[] };

// One page of every kind in each starting look, for the preview. Sources and licenses of the photos: `assets/SOURCES.md`.
export const PAGE_SAMPLES: Readonly<Record<StartLook, Sample>> = {
  photo: {
    photos: {
      night: { url: photoNight, width: 2600, height: 1990, keep: { left: 0.108, top: 0.3, right: 0.588, bottom: 0.72 }, credit: "Alfred Stieglitz, 1898. Art Institute of Chicago" },
      horses: { url: photoHorses, width: 2600, height: 2019, keep: { left: 0.38, top: 0.3, right: 0.84, bottom: 0.8 }, credit: "Alfred Stieglitz, 1893. Art Institute of Chicago" },
      rain: { url: photoRain, width: 2600, height: 1386, keep: { left: 0.325, top: 0.33, right: 0.78, bottom: 0.97 }, credit: "Alfred Stieglitz, 1894. Art Institute of Chicago" },
    },
    pages: [
      { kind: "cover", text: "A photographer went out on an icy night in New York", picture: "night" },
      { kind: "photo", text: "Alfred Stieglitz took his camera out into the New York snow in 1893. He photographed a streetcar driver giving water to his steaming horses.", picture: "horses" },
      { kind: "text-photo", text: "On a wet day in Paris in 1894, Alfred Stieglitz photographed people crossing a boulevard. One man walks the other way, with a parcel under his arm.", picture: "rain" },
      { kind: "number", number: "45 years", text: "passed before Alfred Stieglitz explained why he had photographed the streetcar horses in the snow in 1893." },
      { kind: "whole-photo", text: "Alfred Stieglitz called this photograph An Icy Night. Snow covers a path between two rows of trees in New York.", picture: "night" },
      { kind: "text", text: "Alfred Stieglitz on photographing streetcar horses in the snow: “There seemed to be something related to my deepest feeling in what I saw.”" },
    ],
  },
  poster: {
    photos: {
      maracaibo: { url: posterMaracaibo, width: 2600, height: 1727, keep: { left: 0, top: 0.03, right: 0.75, bottom: 0.9 }, credit: "Photo: Wilfredo Rodríguez, CC0" },
      rotterdam: { url: posterRotterdam, width: 2600, height: 1750, keep: { left: 0.15, top: 0.05, right: 0.85, bottom: 0.95 }, credit: "Photo: Robert Hertel, CC BY 2.0, cropped" },
      stockholm: { url: posterStockholm, width: 1878, height: 1728, keep: { left: 0.05, top: 0.22, right: 0.95, bottom: 0.8 }, credit: "Photo: Julian Herzog, CC BY 4.0, cropped" },
      lisbon: { url: posterLisbon, width: 2600, height: 1461, keep: { left: 0, top: 0, right: 1, bottom: 1 }, credit: "Photo: William Warby, cropped by Bruce1ee, CC BY 2.0" },
    },
    pages: [
      { kind: "cover", text: "To understand a bridge, look under it", picture: "maracaibo" },
      { kind: "photo", text: "Cyclists and walkers cross this bridge in Rotterdam. Below it run a highway and a freight railway.", picture: "rotterdam" },
      { kind: "text-photo", text: "The Vasa Bridge in Stockholm has seven low arches. Ships cannot get from Lake Mälaren to the Baltic Sea this way. They use a lock.", picture: "stockholm" },
      { kind: "number", number: "235 m", text: "The distance between the main towers of the bridge over Lake Maracaibo in Venezuela. Oil tankers sail between them." },
      { kind: "whole-photo", text: "The Vasco da Gama Bridge in Lisbon is high enough for ships at the towers. From there it drops low over the river.", picture: "lisbon" },
      { kind: "text", text: "Under Lisbon’s longest bridge, ships have a gap 420 meters wide." },
    ],
  },
  book: {
    photos: {
      bear: { url: bookBear, width: 2600, height: 1986, keep: { left: 0.27, top: 0.215, right: 0.72, bottom: 0.87 }, credit: "Gilt bronze, China, 202 BCE to 9 CE. Cleveland Museum of Art" },
      jackal: { url: bookJackal, width: 2600, height: 1733, keep: { left: 0.165, top: 0.16, right: 0.8, bottom: 0.78 }, credit: "Copper alloy, Egypt, 664 to 525 BCE. Art Institute of Chicago" },
      frog: { url: bookFrog, width: 2600, height: 2080, keep: { left: 0.175, top: 0.08, right: 0.92, bottom: 0.975 }, credit: "Travertine, Egypt, about 2950 BCE. Cleveland Museum of Art" },
      boar: { url: bookBoar, width: 2600, height: 1918, keep: { left: 0.19, top: 0.18, right: 0.74, bottom: 0.9 }, credit: "Terracotta, Java, 1300s to 1400s. Cleveland Museum of Art" },
    },
    pages: [
      { kind: "cover", text: "This bear probably held down a mat", picture: "bear" },
      { kind: "photo", text: "In ancient Egypt, jackal gods guarded burial sites. This jackal may have sat on top of a shrine.", picture: "jackal" },
      { kind: "text-photo", text: "Egyptians left small frog figures at early temples as offerings. This stone frog is larger. It is about 15 centimeters high and almost 5,000 years old.", picture: "frog" },
      { kind: "number", number: "500 years", text: "A clay piggy bank from Java has stayed whole for at least this long. Most piggy banks were broken to get the coins out." },
      { kind: "whole-photo", text: "This piggy bank from Java wears a chain to show that it guards money.", picture: "boar" },
      { kind: "text", text: "The Javanese word for piggy bank is “celengan.” It comes from “celeng,” which means wild boar." },
    ],
  },
};
