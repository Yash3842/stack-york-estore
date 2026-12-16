/**
 * Store helper chatbot (bonus feature), in English or French (Canada).
 * Rule-based: answers common questions about shipping, returns, cancellations,
 * payment and accounts, looks up the shopper's own orders, and searches the live
 * catalog for product questions ("do you have airpods?", "portables moins de 1000").
 * The language comes from the request (Accept-Language), so the widget matches the page.
 */
const DAOFactory = require('../dao/DAOFactory');
const v = require('../utils/validators');
const { FREE_SHIPPING_OVER, SHIPPING_FEE, withLifecycle, RETURN_WINDOW_DAYS, CANCEL_WINDOW_HOURS } = require('./orderService');

const END = /^\s*(end( chat)?|stop|bye|good ?bye|quit|exit|close|done|no thanks?|that'?s all|thanks?( you)?( so much)?|thx|ty|terminer|fin|au revoir|bye bye|merci( beaucoup)?|c'?est tout|non merci|quitter|fermer)\s*[.!]*\s*$/i;
const ORDER_WORDS = /\b(order|orders|track|tracking|where('| i)?s my|status|delivery status|shipped|commande|commandes|suivre|suivi|statut|o[uù] en est)\b/i;
const ORDER_NO = /\bSY-\d{8}-[0-9A-F]{4}\b/i;
const LONG_NUMBER = /\b\d{6,}\b/;
const RETURN_WORDS = /\b(return|returns|returning|refund|refunds|exchange|send (it )?back|retour|retours|retourner|rembours\w*|échange\w*|echange\w*)\b/i;
const CANCEL_WORDS = /\b(cancel|cancell?ation|cancelling|canceling|annul\w*)\b/i;
const MY_ORDERS = ['paid', 'cancelled', 'refunded'];

const LOCALE = { en: 'en-CA', fr: 'fr-CA' };
const fmtDate = (d, lang) => new Date(d).toLocaleDateString(LOCALE[lang], { year: 'numeric', month: 'short', day: 'numeric' });
const money = (n, lang) => new Intl.NumberFormat(LOCALE[lang], { style: 'currency', currency: 'CAD' }).format(Number(n) || 0);

/** Every sentence the bot can say, in both languages. */
const T = {
  en: {
    chips: { suggest: ['Laptops under $1000', 'Track my order', 'Returns', 'Cancel an order', 'End chat'], track: 'Track my order', returns: 'Returns', cancel: 'Cancel an order', shipping: 'Shipping', end: 'End chat' },
    myOrders: 'My orders', signIn: 'Sign in',
    bye: (name) => `Thanks for chatting${name}! This conversation is closed - tap "Start a new chat" any time you need help.`,
    privateOrder: (no) => `To keep orders private I can only look up ${no} for its owner. Please sign in, then ask me again - or see it under Account > Orders.`,
    signInOrders: 'Sign in and I can tell you the status of your orders. Order numbers look like SY-20261204-4F2A and are in your confirmation email.',
    notFound: (no) => `I couldn't find order ${no} on your account. Check the number in your confirmation email, or see Account > Orders.`,
    oneOrder: (o, d, m, st) => `Order ${o} (placed ${d}, ${m}): ${st}`,
    badNumber: (last) => `That doesn't look like one of our order numbers - ours look like SY-20261204-4F2A.${last ? ` Your latest order is ${last}.` : ''}`,
    lastShort: (o, d, m) => `${o} from ${d} (${m})`,
    noOrders: 'You have no orders yet. When you check out, your order and its status will show up here and under Account > Orders.',
    latest: (o, d, m, st, n) => `Your latest order is ${o}, placed ${d} for ${m}: ${st} You have ${n} order${n === 1 ? '' : 's'} in total (Account > Orders).`,
    stage: {
      processing: (lc, f) => `it's being prepared and ships by ${f(lc.shipsBy)}. You can still cancel it until then.`,
      shipped: (lc, f) => `it has shipped and should arrive by ${f(lc.deliveredBy)}.`,
      delivered: (lc, f) => `it was delivered.${lc.canReturn ? ` You can return it until ${f(lc.returnBy)}.` : ''}`,
      return_requested: (lc, f, o) => `a return is open (${o.returnRequest?.rma}). We'll refund you when the items arrive.`,
      refunded: () => 'it was returned and refunded.',
      cancelled: () => 'it was cancelled and refunded.',
      other: (lc) => `status: ${lc.label}.`,
    },
    linkCancel: (no) => `Cancel ${no}`,
    linkReturn: (no) => `Return ${no}`,
    cancelSteps: `You can cancel an order until it ships (about ${CANCEL_WINDOW_HOURS} hours after you place it). Open the order, tap "Cancel order", pick a reason and confirm - the full amount goes back to your card and you get an email.`,
    returnSteps: `Returns are free within ${RETURN_WINDOW_DAYS} days of your order, once it's delivered. How it works: 1) open the order and tap "Return items", 2) pick a reason, 3) you get a return number (RMA) by email, 4) drop the box at any Canada Post location, 5) we refund your card when it arrives.`,
    signInFirst: 'Sign in first so I can show which of your orders qualify.',
    canCancel: 'These orders can still be cancelled:',
    tooLateCancel: 'None of your orders can be cancelled any more because they have already shipped - but you can return delivered orders for a full refund:',
    noneCancel: (shipped) => `Right now none of your orders can be cancelled${shipped ? ' (they have already shipped - you can return them once delivered)' : ''}.`,
    canReturn: 'These orders can be returned:',
    cancelInstead: 'Your recent order hasn\'t shipped yet, so instead of a return you can simply cancel it for a full refund:',
    noneReturn: (shipped) => `Right now none of your orders can be returned${shipped ? ' - yours is still on its way; you can start a return once it arrives' : ''}.`,
    faq: [
      [/ship|deliver/i, `Shipping is free on orders over $${FREE_SHIPPING_OVER}. Below that it's a flat $${SHIPPING_FEE}. We ship anywhere in Canada.`],
      [/tax|hst|gst|qst/i, 'Tax is based on the province you ship to, e.g. 13% HST in Ontario and 14.975% GST+QST in Quebec.'],
      [/pay|card|credit|visa|mastercard/i, 'We accept Visa, Mastercard, Amex and Discover. You can save a card to your profile - we only keep the last 4 digits.'],
      [/account|sign ?up|register|password|log ?in/i, 'Create an account from "Register" at the top. Your cart is kept when you sign in, and you can see your purchase history under your account. Forgot your password? Use "Forgot password?" on the sign-in page.'],
      [/hour|open|contact|phone|email|help/i, 'Our online store is open 24/7. For help, email support@stackyork.example or use this chat.'],
      [/^(hi|hello|hey|yo)\b/i, 'Hi! I can help you find products or answer questions about shipping, returns and payment.'],
    ],
    found: (what, budget) => `Here are some ${what}${budget ? ` under $${budget}` : ''} we have in stock:`,
    matches: 'matches',
    cat: { Phones: 'phones', Laptops: 'laptops', Tablets: 'tablets', Audio: 'audio products', Wearables: 'wearables', Accessories: 'accessories' },
    nothing: 'Sorry, nothing in stock matches that right now. Try a higher budget or another category.',
    unknown: (name) => `I'm not sure I understood that${name}. I can find products (e.g. "laptops under 1000"), track your orders and answer questions about shipping, returns, cancellations, payment and accounts.`,
  },
  fr: {
    chips: { suggest: ['Portables à moins de 1000 $', 'Suivre ma commande', 'Retours', 'Annuler une commande', 'Terminer'], track: 'Suivre ma commande', returns: 'Retours', cancel: 'Annuler une commande', shipping: 'Livraison', end: 'Terminer' },
    myOrders: 'Mes commandes', signIn: 'Se connecter',
    bye: (name) => `Merci d’avoir clavardé${name}! Cette conversation est terminée - touchez « Commencer une nouvelle conversation » au besoin.`,
    privateOrder: (no) => `Pour protéger la confidentialité des commandes, je ne peux consulter ${no} que pour son propriétaire. Connectez-vous, puis redemandez-moi - ou consultez Compte > Commandes.`,
    signInOrders: 'Connectez-vous et je pourrai vous donner le statut de vos commandes. Les numéros de commande ressemblent à SY-20261204-4F2A et figurent dans votre courriel de confirmation.',
    notFound: (no) => `Je ne trouve pas la commande ${no} dans votre compte. Vérifiez le numéro dans votre courriel de confirmation, ou consultez Compte > Commandes.`,
    oneOrder: (o, d, m, st) => `Commande ${o} (passée le ${d}, ${m}) : ${st}`,
    badNumber: (last) => `Ce numéro ne ressemble pas à nos numéros de commande - les nôtres ressemblent à SY-20261204-4F2A.${last ? ` Votre dernière commande est ${last}.` : ''}`,
    lastShort: (o, d, m) => `${o} du ${d} (${m})`,
    noOrders: 'Vous n’avez encore aucune commande. Après votre passage à la caisse, votre commande et son statut apparaîtront ici et dans Compte > Commandes.',
    latest: (o, d, m, st, n) => `Votre dernière commande est ${o}, passée le ${d} pour ${m} : ${st} Vous avez ${n} commande${n === 1 ? '' : 's'} au total (Compte > Commandes).`,
    stage: {
      processing: (lc, f) => `elle est en préparation et sera expédiée d’ici le ${f(lc.shipsBy)}. Vous pouvez encore l’annuler d’ici là.`,
      shipped: (lc, f) => `elle a été expédiée et devrait arriver d’ici le ${f(lc.deliveredBy)}.`,
      delivered: (lc, f) => `elle a été livrée.${lc.canReturn ? ` Vous pouvez la retourner jusqu’au ${f(lc.returnBy)}.` : ''}`,
      return_requested: (lc, f, o) => `un retour est en cours (${o.returnRequest?.rma}). Nous vous rembourserons à la réception des articles.`,
      refunded: () => 'elle a été retournée et remboursée.',
      cancelled: () => 'elle a été annulée et remboursée.',
      other: (lc) => `statut : ${lc.label}.`,
    },
    linkCancel: (no) => `Annuler ${no}`,
    linkReturn: (no) => `Retourner ${no}`,
    cancelSteps: `Vous pouvez annuler une commande jusqu’à son expédition (environ ${CANCEL_WINDOW_HOURS} heures après l’avoir passée). Ouvrez la commande, touchez « Annuler la commande », choisissez une raison et confirmez - le montant complet est remboursé sur votre carte et vous recevez un courriel.`,
    returnSteps: `Les retours sont gratuits dans les ${RETURN_WINDOW_DAYS} jours suivant votre commande, une fois livrée. Comment faire : 1) ouvrez la commande et touchez « Retourner des articles », 2) choisissez une raison, 3) vous recevez un numéro de retour (RMA) par courriel, 4) déposez la boîte dans un bureau de Postes Canada, 5) nous remboursons votre carte à la réception.`,
    signInFirst: 'Connectez-vous d’abord pour que je vous montre les commandes admissibles.',
    canCancel: 'Ces commandes peuvent encore être annulées :',
    tooLateCancel: 'Aucune de vos commandes ne peut plus être annulée, car elles ont déjà été expédiées - mais vous pouvez retourner les commandes livrées pour un remboursement complet :',
    noneCancel: (shipped) => `Pour l’instant, aucune de vos commandes ne peut être annulée${shipped ? ' (elles ont déjà été expédiées - vous pourrez les retourner une fois livrées)' : ''}.`,
    canReturn: 'Ces commandes peuvent être retournées :',
    cancelInstead: 'Votre commande récente n’a pas encore été expédiée : au lieu d’un retour, vous pouvez simplement l’annuler pour un remboursement complet :',
    noneReturn: (shipped) => `Pour l’instant, aucune de vos commandes ne peut être retournée${shipped ? ' - la vôtre est encore en route; vous pourrez amorcer un retour à sa réception' : ''}.`,
    faq: [
      [/livr|exp[ée]di|frais de port|ship|deliver/i, `La livraison est gratuite pour les commandes de plus de ${FREE_SHIPPING_OVER} $. En dessous, c’est un tarif fixe de ${String(SHIPPING_FEE).replace('.', ',')} $. Nous livrons partout au Canada.`],
      [/tax|tps|tvq|tvh|hst|gst|qst/i, 'Les taxes dépendent de la province de livraison, p. ex. TVH de 13 % en Ontario et TPS + TVQ de 14,975 % au Québec.'],
      [/pai|pay|carte|cr[ée]dit|visa|mastercard/i, 'Nous acceptons Visa, Mastercard, Amex et Discover. Vous pouvez enregistrer une carte dans votre profil - nous ne conservons que les 4 derniers chiffres.'],
      [/compte|inscri|mot de passe|connect|account|password|log ?in/i, 'Créez un compte avec « S’inscrire » en haut de la page. Votre panier est conservé quand vous vous connectez, et votre historique d’achats est dans votre compte. Mot de passe oublié? Utilisez « Mot de passe oublié? » sur la page de connexion.'],
      [/heure|ouvert|contact|t[ée]l[ée]phone|courriel|aide|help/i, 'Notre boutique en ligne est ouverte 24 h sur 24, 7 jours sur 7. Pour de l’aide, écrivez à support@stackyork.example ou utilisez ce clavardage.'],
      [/^(bonjour|salut|allo|allô|bonsoir|hi|hello)\b/i, 'Bonjour! Je peux vous aider à trouver des produits ou répondre à vos questions sur la livraison, les retours et le paiement.'],
    ],
    found: (what, budget) => `Voici des ${what}${budget ? ` à moins de ${budget} $` : ''} en stock :`,
    matches: 'produits correspondants',
    cat: { Phones: 'téléphones', Laptops: 'portables', Tablets: 'tablettes', Audio: 'produits audio', Wearables: 'objets connectés', Accessories: 'accessoires' },
    nothing: 'Désolé, rien en stock ne correspond pour l’instant. Essayez un budget plus élevé ou une autre catégorie.',
    unknown: (name) => `Je ne suis pas certain d’avoir compris${name}. Je peux trouver des produits (p. ex. « portables moins de 1000 »), suivre vos commandes et répondre à vos questions sur la livraison, les retours, les annulations, le paiement et les comptes.`,
  },
};

const CATEGORY_WORDS = {
  Phones: /phone|iphone|pixel|galaxy s|galaxy a|t[ée]l[ée]phone|cellulaire|cell/i,
  Laptops: /laptop|notebook|macbook|thinkpad|xps|portable|ordinateur/i,
  Tablets: /tablet|ipad|tab |tablette/i,
  Audio: /headphone|earbud|airpod|speaker|audio|casque|[ée]couteur|haut-parleur/i,
  Wearables: /watch|wearable|fitness|montre/i,
  Accessories: /mouse|keyboard|charger|accessor|souris|clavier|chargeur|accessoire/i,
};

const STOP = /\b(do|you|have|any|the|a|an|i|want|need|looking|for|show|me|some|please|is|are|there|in|stock|under|below|less|than|cheap|cheapest|best|what|which|price|of|buy|to|get|avez|vous|des|les|le|la|un|une|je|veux|cherche|pour|moins|sous|que|de|du|en|prix|svp|est|ce|qui|quel|quels|acheter)\b/gi;

function statusLine(o, lang) {
  const lc = o.lifecycle;
  const f = (d) => fmtDate(d, lang);
  const s = T[lang].stage;
  return (s[lc.stage] || s.other)(lc, f, o);
}

async function myOrders(user) {
  return (await DAOFactory.get('order').findByUser(user._id, { status: MY_ORDERS })).map(withLifecycle);
}

/** Order questions: look the order up when the customer is signed in. */
async function orderReply(message, user, lang) {
  const L = T[lang];
  const asked = message.match(ORDER_NO)?.[0]?.toUpperCase();
  if (!user) return asked ? L.privateOrder(asked) : L.signInOrders;
  const orders = await myOrders(user);
  if (asked) {
    const o = orders.find((x) => x.orderNumber === asked);
    if (!o) return L.notFound(asked);
    return L.oneOrder(o.orderNumber, fmtDate(o.createdAt, lang), money(o.total, lang), statusLine(o, lang));
  }
  if (LONG_NUMBER.test(message)) {
    const last = orders[0];
    return L.badNumber(last ? L.lastShort(last.orderNumber, fmtDate(last.createdAt, lang), money(last.total, lang)) : '');
  }
  if (!orders.length) return L.noOrders;
  const last = orders[0];
  return L.latest(last.orderNumber, fmtDate(last.createdAt, lang), money(last.total, lang), statusLine(last, lang), orders.length);
}

const orderLink = (o, hash, L) => ({ label: hash === 'cancel' ? L.linkCancel(o.orderNumber) : L.linkReturn(o.orderNumber), href: `order.html?id=${o._id}#${hash}` });

/** Returns and cancellations: explain the steps and link straight to the orders that qualify. */
async function afterSaleReply(kind, user, lang) {
  const L = T[lang];
  const steps = kind === 'cancel' ? L.cancelSteps : L.returnSteps;
  if (!user) {
    return { reply: `${steps} ${L.signInFirst}`, actions: [{ label: L.signIn, href: 'login.html' }, { label: L.myOrders, href: 'account.html' }] };
  }
  const orders = await myOrders(user);
  const cancellable = orders.filter((o) => o.lifecycle.canCancel);
  const returnable = orders.filter((o) => o.lifecycle.canReturn);
  const shipped = orders.some((o) => o.lifecycle.stage === 'shipped');
  const links = (list, hash) => list.slice(0, 3).map((o) => orderLink(o, hash, L));
  const mine = [{ label: L.myOrders, href: 'account.html' }];
  if (kind === 'cancel') {
    if (cancellable.length) return { reply: `${steps} ${L.canCancel}`, actions: links(cancellable, 'cancel') };
    if (returnable.length) return { reply: L.tooLateCancel, actions: links(returnable, 'return') };
    return { reply: `${steps} ${L.noneCancel(shipped)}`, actions: mine };
  }
  if (returnable.length) return { reply: `${steps} ${L.canReturn}`, actions: links(returnable, 'return') };
  if (cancellable.length) return { reply: L.cancelInstead, actions: links(cancellable, 'cancel') };
  return { reply: `${steps} ${L.noneReturn(shipped)}`, actions: mine };
}

async function reply(body = {}, user = undefined, lang = 'en') {
  if (body.lang === 'fr' || body.lang === 'en') lang = body.lang;
  if (!T[lang]) lang = 'en';
  const L = T[lang];
  const message = v.str(body.message, 'Message', { max: 300 });
  const name = user?.firstName ? `, ${user.firstName}` : '';
  const C = L.chips;

  if (END.test(message)) return { reply: L.bye(name), products: [], end: true };

  if (CANCEL_WORDS.test(message) || RETURN_WORDS.test(message)) {
    const cancel = CANCEL_WORDS.test(message);
    const r = await afterSaleReply(cancel ? 'cancel' : 'return', user, lang);
    return { ...r, products: [], suggestions: [C.track, cancel ? C.returns : C.cancel, C.end] };
  }
  if (ORDER_NO.test(message) || ORDER_WORDS.test(message) || /^\s*\d{6,}\s*$/.test(message)) {
    return {
      reply: await orderReply(message, user, lang),
      products: [],
      suggestions: [C.returns, C.cancel, C.end],
      actions: user ? [{ label: L.myOrders, href: 'account.html' }] : [{ label: L.signIn, href: 'login.html' }],
    };
  }

  const budget = message.match(/(?:under|below|less than|moins de|sous|<)\s*\$?\s*(\d{2,5})/i);
  const category = Object.entries(CATEGORY_WORDS).find(([, re]) => re.test(message))?.[0];
  const keywords = message.replace(/\$?\d+/g, ' ').replace(STOP, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim().split(/\s+/).filter((w) => w.length > 2);

  const faq = L.faq.find(([re]) => re.test(message));
  if (faq && !category && !budget) return { reply: faq[1], products: [], suggestions: C.suggest };

  const items = DAOFactory.get('item');
  const filters = { inStock: true, sort: budget ? 'price-desc' : 'popular', limit: 3 };
  if (budget) filters.maxPrice = Number(budget[1]);
  let found = { items: [] };
  if (category) found = await items.search({ ...filters, category });
  if (!found.items.length && keywords.length) {
    for (const k of keywords) {
      found = await items.search({ ...filters, q: k });
      if (found.items.length) break;
    }
  }

  if (found.items.length) {
    const products = found.items.map((i) => ({ _id: i._id, name: i.name, price: i.price, quantity: i.quantity }));
    const what = category ? L.cat[category] : L.matches;
    return { reply: L.found(what, budget?.[1]), products, suggestions: [C.shipping, C.track, C.end] };
  }
  if (faq) return { reply: faq[1], products: [], suggestions: C.suggest };
  if (category || budget) return { reply: L.nothing, products: [], suggestions: C.suggest };
  return { reply: L.unknown(name), products: [], suggestions: C.suggest };
}

module.exports = { reply };
