import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { AppText } from '@/components/AppText';

// Almarai's dots under a final ي reach far below the line. With a line shorter than
// about 1.5 times the size, Android clips them and "تعليمي" reads as "تعليمى".
describe('AppText', () => {
  const almarai = ['body', 'muted', 'small', 'meta', 'label'] as const;

  it.each(almarai)('gives %s text room for the dots under ي', async (variant) => {
    await render(<AppText variant={variant}>تعليمي</AppText>);
    const style = StyleSheet.flatten(screen.getByText('تعليمي').props.style);
    expect(style.lineHeight / style.fontSize).toBeGreaterThanOrEqual(1.5);
  });
});
