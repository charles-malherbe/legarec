/** Addresses at these domains belong to people, not to the company they work for. */
const WEBMAIL = new Set(
  `gmail.com googlemail.com icloud.com me.com mac.com msn.com ymail.com rocketmail.com mail.com email.com mailo.com netcourrier.com
  orange.fr wanadoo.fr free.fr sfr.fr neuf.fr cegetel.net bbox.fr laposte.net numericable.fr numericable.com noos.fr club-internet.fr
  aliceadsl.fr alice.fr 9online.fr 9business.fr libertysurf.fr worldonline.fr tiscali.fr voila.fr dbmail.com caramail.com lycos.fr
  proton.me protonmail.com protonmail.ch pm.me tutanota.com tutamail.com tuta.io tuta.com fastmail.com hey.com hushmail.com
  zohomail.com zohomail.eu yandex.com yandex.ru mail.ru skynet.be telenet.be bluewin.ch web.de t-online.de libero.it duck.com`.split(/\s+/u),
);
/** The same provider in every country: « yahoo.fr », « hotmail.co.uk ». */
const WEBMAIL_BRANDS = new Set(['yahoo', 'hotmail', 'outlook', 'live', 'gmx', 'aol']);

export function isWebmail(domain: string): boolean {
  return WEBMAIL.has(domain) || (WEBMAIL_BRANDS.has(domain.split('.')[0]!) && domain.split('.').length <= 3);
}

/**
 * Never visited, even when given as the site of a company: the social networks (excluded by the mission), and the directories
 * and marketplaces, whose pages speak of a company without being its own.
 */
const FOREIGN = `linkedin.com facebook.com fb.com instagram.com twitter.com x.com threads.net tiktok.com youtube.com youtu.be pinterest.com
  pinterest.fr snapchat.com viadeo.com xing.com whatsapp.com t.me linktr.ee google.com google.fr bing.com wikipedia.org pagesjaunes.fr
  pappers.fr societe.com infogreffe.fr verif.com manageo.fr kompass.com europages.fr annuaire-entreprises.data.gouv.fr insee.fr
  rubypayeur.com score3.fr b-reputation.com figaro.fr lefigaro.fr mappy.com yelp.fr yelp.com tripadvisor.fr tripadvisor.com trustpilot.com
  indeed.fr indeed.com welcometothejungle.com amazon.fr amazon.com leboncoin.fr doctolib.fr`.split(/\s+/u);

export function isForeign(domain: string): boolean {
  return FOREIGN.some((name) => domain === name || domain.endsWith(`.${name}`));
}

/**
 * The French hosting companies, whose SIREN stands in the legal notices of their clients (the law asks for the name of the
 * host). Read in the public register on 19/12/2026.
 */
export const HOST_SIRENS = new Set([
  '424761419', // OVH
  '433115904', // Scaleway (Online)
  '423093459', // Gandi
  '510909807', // o2switch
  '431303775', // IONOS
  '851993683', // LWS
  '450453881', // Groupe LWS
]);
