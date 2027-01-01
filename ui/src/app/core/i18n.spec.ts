import da from '../../assets/i18n/da-DK.json';
import de from '../../assets/i18n/de-DE.json';
import en from '../../assets/i18n/en-US.json';
import es from '../../assets/i18n/es-ES.json';
import fr from '../../assets/i18n/fr-FR.json';
import ja from '../../assets/i18n/ja-JP.json';
import ko from '../../assets/i18n/ko-KR.json';
import nl from '../../assets/i18n/nl-NL.json';
import zh from '../../assets/i18n/zh-CN.json';

it('every language has the same texts: a missing one shows its key', () => {
  const keys = (texts: object, prefix = ''): string[] => Object.entries(texts)
    .flatMap(([key, value]) => typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [prefix + key]).sort();
  for (const [name, texts] of Object.entries({da, de, es, fr, ja, ko, nl, zh})) {
    expect(keys(texts)).withContext(name).toEqual(keys(en));
  }
});
