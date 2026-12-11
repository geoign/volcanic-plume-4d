// The page "About and sources": the prose is in the HTML in both languages; this fills the rank table and the citation.
import { chrome, citation, t, addStrings, el, rankBadge, RANK_ORDER, REPO_URL, setTitle } from "./common.js";

addStrings({
  rank_N_desc: {
    en: "A pair of imagers that this project can read saw the eruption, but it has not been solved yet.",
    ja: "本研究で読める衛星の組が噴火を見ているが、まだ解いていないもの。",
  },
  rank_X_desc: {
    en: "No height of the eruption cloud: no pair of imagers that can be read, a cloud too small or too thin, or a cloud that cannot be told from the cloud around it. Each page gives the reason.",
    ja: "噴煙の高度が得られなかったもの。読める衛星の組がない、雲が小さすぎるか薄すぎる、周りの雲と区別できない、などの場合で、理由は各ページに書いています。",
  },
  th_rank: { en: "Rank", ja: "ランク" },
  th_meaning: { en: "Meaning", ja: "意味" },
});
chrome("about");
setTitle(t("nav_about"));
document.getElementById("rank-table").append(
  el("thead", {}, el("tr", {}, el("th", { text: t("th_rank") }), el("th", { text: t("th_meaning") }))),
  el("tbody", {}, RANK_ORDER.map((r) => el("tr", {}, el("td", { style: "white-space:nowrap" }, rankBadge(r), " ", el("strong", { text: t(`rank_${r}`) })), el("td", { text: t(`rank_${r}_desc`) })))));
for (const id of ["cite-en", "cite-ja"]) document.getElementById(id).textContent = citation();
for (const a of document.querySelectorAll("a.repo-link")) a.href = REPO_URL;
