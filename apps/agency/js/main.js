// The agency page: the scripted tricks, and Hopwell's assistant once it boots.
import { AgencyPage } from "./agency-page.js";
import { ready } from "../site.js";

AgencyPage.mount();
ready.then((engine) => AgencyPage.attachEngine(engine));
