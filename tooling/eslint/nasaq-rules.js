/**
 * Local ESLint rules that protect the two promises of the build plan (section 9):
 * every word the user sees comes from the strings file, and the layout only uses
 * logical directions (start/end), never left/right.
 */

const LETTER = /\p{L}/u;
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/u;

/** JSX attributes whose value is read by people (or screen readers). */
const UI_TEXT_ATTRIBUTES = new Set([
  'alt',
  'title',
  'placeholder',
  'label',
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
]);

const noHardcodedUiText = {
  meta: {
    type: 'problem',
    docs: { description: 'UI text must come from the strings file (packages/i18n).' },
    messages: {
      text: 'نص مكتوب مباشرة بالواجهة. حطه بملف الترجمة واستخدم t().',
      attribute: 'قيمة «{{name}}» تنقرا للمستخدم. حطها بملف الترجمة واستخدم t().',
    },
    schema: [],
  },
  create(context) {
    return {
      JSXText(node) {
        if (LETTER.test(node.value)) context.report({ node, messageId: 'text' });
      },
      JSXAttribute(node) {
        const name = typeof node.name.name === 'string' ? node.name.name : '';
        if (!UI_TEXT_ATTRIBUTES.has(name) || !node.value) return;
        const value = node.value;
        const literal =
          value.type === 'Literal'
            ? value.value
            : value.type === 'JSXExpressionContainer' && value.expression.type === 'Literal'
              ? value.expression.value
              : null;
        if (typeof literal === 'string' && LETTER.test(literal)) {
          context.report({ node, messageId: 'attribute', data: { name } });
        }
      },
    };
  },
};

const noArabicLiteral = {
  meta: {
    type: 'problem',
    docs: { description: 'Arabic text lives only in the strings file.' },
    messages: {
      arabic: 'نص عربي داخل الكود. مكانه ملف الترجمة packages/i18n/src/locales.',
    },
    schema: [],
  },
  create(context) {
    const check = (node, text) => {
      if (typeof text === 'string' && ARABIC.test(text)) {
        context.report({ node, messageId: 'arabic' });
      }
    };
    return {
      Literal(node) {
        check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked);
      },
      JSXText(node) {
        check(node, node.value);
      },
    };
  },
};

const PHYSICAL_STYLE_KEYS = new Set([
  'left',
  'right',
  'marginLeft',
  'marginRight',
  'paddingLeft',
  'paddingRight',
  'borderLeft',
  'borderRight',
  'borderLeftWidth',
  'borderRightWidth',
  'borderLeftColor',
  'borderRightColor',
  'borderLeftStyle',
  'borderRightStyle',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'scrollMarginLeft',
  'scrollMarginRight',
  'scrollPaddingLeft',
  'scrollPaddingRight',
]);
const DIRECTIONAL_VALUE_KEYS = new Set(['textAlign', 'float', 'clear']);

const noPhysicalStyle = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Inline styles and StyleSheet.create use logical properties (start/end), not left/right.',
    },
    messages: {
      property: '«{{name}}» يعتمد على اليسار واليمين. استخدم الخاصية المنطقية (inline-start/end).',
      value: 'القيمة «{{value}}» تعتمد على الاتجاه. استخدم start أو end.',
    },
    schema: [],
  },
  create(context) {
    const checkStyle = (expression) => {
      if (!expression || expression.type !== 'ObjectExpression') return;
      for (const prop of expression.properties) {
        if (prop.type !== 'Property') continue;
        const key =
          prop.key.type === 'Identifier'
            ? prop.key.name
            : prop.key.type === 'Literal'
              ? String(prop.key.value)
              : '';
        if (PHYSICAL_STYLE_KEYS.has(key)) {
          context.report({ node: prop, messageId: 'property', data: { name: key } });
        } else if (
          DIRECTIONAL_VALUE_KEYS.has(key) &&
          prop.value.type === 'Literal' &&
          (prop.value.value === 'left' || prop.value.value === 'right')
        ) {
          context.report({ node: prop, messageId: 'value', data: { value: prop.value.value } });
        }
      }
    };
    return {
      JSXAttribute(node) {
        if (node.name.name !== 'style') return;
        checkStyle(node.value?.type === 'JSXExpressionContainer' ? node.value.expression : null);
      },
      // React Native: every style in StyleSheet.create({ name: { ... } }).
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type !== 'MemberExpression' ||
          callee.object.type !== 'Identifier' ||
          callee.object.name !== 'StyleSheet' ||
          callee.property.type !== 'Identifier' ||
          callee.property.name !== 'create'
        )
          return;
        const styles = node.arguments[0];
        if (styles?.type !== 'ObjectExpression') return;
        for (const style of styles.properties) {
          if (style.type === 'Property') checkStyle(style.value);
        }
      },
    };
  },
};

export default {
  meta: { name: 'eslint-plugin-nasaq' },
  rules: {
    'no-hardcoded-ui-text': noHardcodedUiText,
    'no-arabic-literal': noArabicLiteral,
    'no-physical-style': noPhysicalStyle,
  },
};
