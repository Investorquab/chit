// The brand desk page: wire the forms, then give the chit to the assistant once it boots.
import { BrandPage } from "./brand-page.js";
import { ready } from "../site.js";

BrandPage.mount();
ready.then((engine) => BrandPage.attachEngine(engine));
