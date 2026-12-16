import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Alert, Button, IconBack, TextArea, TextField } from './index';

afterEach(cleanup);

describe('Button', () => {
  it('is a plain button by default so it never submits a form by accident', () => {
    render(<Button>سوّي الفيديو</Button>);
    expect(screen.getByRole('button', { name: 'سوّي الفيديو' })).toHaveProperty('type', 'button');
  });

  it('blocks a second press while loading', () => {
    render(<Button loading>سوّي الفيديو</Button>);
    const button = screen.getByRole('button');
    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });
});

describe('TextField', () => {
  it('ties the visible label to the input', () => {
    render(<TextField label="رقم الهاتف" />);
    expect(screen.getByLabelText('رقم الهاتف').tagName).toBe('INPUT');
  });

  it('marks the input invalid and reads the error out with it', () => {
    render(<TextField label="رقم الهاتف" hint="يوصلك رمز" error="الرقم ناقص" />);
    const input = screen.getByLabelText('رقم الهاتف');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const describedBy = input.getAttribute('aria-describedby') ?? '';
    const texts = describedBy.split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual(['يوصلك رمز', 'الرقم ناقص']);
  });

  it('types phone numbers left to right', () => {
    render(<TextField label="رقم الهاتف" ltr />);
    expect(screen.getByLabelText('رقم الهاتف').getAttribute('dir')).toBe('ltr');
  });
});

describe('TextArea', () => {
  it('ties the visible label to a field of several lines, with its hint and error', () => {
    render(<TextArea label="نص الإشعار" hint="12 من 180" error="اكتب النص" />);
    const field = screen.getByLabelText('نص الإشعار');
    expect(field.tagName).toBe('TEXTAREA');
    expect(field.getAttribute('rows')).toBe('3');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const describedBy = field.getAttribute('aria-describedby') ?? '';
    const texts = describedBy.split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(texts).toEqual(['12 من 180', 'اكتب النص']);
  });
});

describe('Alert', () => {
  it('announces errors right away', () => {
    render(<Alert tone="danger">فشل التوليد</Alert>);
    expect(screen.getByRole('alert').textContent).toContain('فشل التوليد');
  });

  it('announces other messages politely', () => {
    render(<Alert tone="success">خلص الفيديو</Alert>);
    expect(screen.getByRole('status').textContent).toContain('خلص الفيديو');
  });
});

describe('directional icons', () => {
  it('are marked so the stylesheet mirrors them in Arabic', () => {
    const { container } = render(<IconBack />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('class')).toMatch(/directional/);
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });
});
