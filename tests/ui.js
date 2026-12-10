// ホームとナビの再設計（docs/DESIGN.md 11）に合わせた、テスト共通の画面操作
// ナビは5項目（ホーム・映像・ランキング・資料・マイページ）。用語集・カード表は「資料」、大会記録（成績）は「マイページ」の中
module.exports = {
  /* 「種目やカテゴリを選んで練習」（折りたたみ）を開く。開閉は端末に覚えるので、閉じているときだけ押す */
  async openCustom(p) {
    if (!(await p.evaluate(() => document.getElementById('h-custom').open))) await p.click('#h-custom summary');
  },
  /* ホームから「設定を選んで練習」で始める（count は '5' | '10' | '20' | 'all'） */
  async startCustom(p, count) {
    await p.click('[data-nav=home]');
    await module.exports.openCustom(p);
    if (count) await p.check(`input[name=count][value="${count}"]`, { force: true });
    await p.click('#start');
  },
  /* ランク戦を始める。初回（記録ゼロ）はホームに出さないので、そのときはボタンを直接押す */
  async startRanked(p) {
    await p.click('[data-nav=home]');
    if (await p.isVisible('#start-ranked')) await p.click('#start-ranked');
    else await p.evaluate(() => document.getElementById('start-ranked').click());
  },
  /* 練習中の「中断する」。画面内の確認が出たら、中断する側を押す */
  async quitRun(p) {
    await p.click('#quit');
    if (await p.isVisible('#cf')) await p.click('#cf-yes');
    await p.waitForTimeout(50);
  },
  /* 資料（用語集｜カード表） */
  async goLib(p, which) {
    await p.click('[data-nav=library]');
    await p.click(`[data-lib=${which}]:visible`);
  },
  /* マイページの中の大会記録 */
  async goResults(p) {
    await p.click('[data-nav=mypage]');
    await p.click('#mp-results');
  },
};
