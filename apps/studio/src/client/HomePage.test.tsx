import { t } from '@nasaq/i18n';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HomePage } from './pages/HomePage';
import { address, cleanPages, renderAt, serve, SIGNED_IN, SIGNED_OUT } from './testing';

cleanPages();

const box = () => screen.getByLabelText<HTMLTextAreaElement>(t('start.promptLabel'));
const tryButton = (id: 'restaurant' | 'coffee' | 'lesson' | 'greeting') =>
  screen.queryByRole('button', {
    name: t('start.tryLabel', { name: t(`homeTemplates.items.${id}.name`) }),
  });

describe('HomePage', () => {
  it('lets a visitor write, and keeps what they wrote while they sign in to make the video', () => {
    serve(SIGNED_OUT);
    renderAt('/', <HomePage />);
    expect(screen.getByRole('heading', { level: 1, name: t('start.greeting') })).toBeTruthy();

    fireEvent.change(box(), { target: { value: 'إعلان لمقهى بشارع المتنبي' } });
    fireEvent.click(screen.getByRole('button', { name: t('start.make') }));

    expect(address()).toBe('/sign-in?next=%2Fnew');
    expect(sessionStorage.getItem('utu.draft.text')).toBe('إعلان لمقهى بشارع المتنبي');
  });

  it('gives an idea when asked, a different one each time', () => {
    serve(SIGNED_OUT);
    renderAt('/', <HomePage />);
    const inspire = screen.getByRole('button', { name: t('start.inspire') });
    fireEvent.click(inspire);
    expect(box().value).toBe(t('start.ideas.one'));
    fireEvent.click(inspire);
    expect(box().value).toBe(t('start.ideas.two'));
  });

  it("puts a template's scenario in the box, to edit", () => {
    serve(SIGNED_OUT);
    renderAt('/', <HomePage />);
    fireEvent.click(tryButton('coffee')!);
    expect(box().value).toBe(t('homeTemplates.items.coffee.text'));
    expect(document.activeElement).toBe(box());
  });

  it('shows the templates of one kind', () => {
    serve(SIGNED_OUT);
    renderAt('/', <HomePage />);
    const edu = screen.getByRole('button', { name: t('homeTemplates.categories.edu') });
    fireEvent.click(edu);
    expect(edu.getAttribute('aria-pressed')).toBe('true');
    expect(tryButton('lesson')).toBeTruthy();
    expect(tryButton('coffee')).toBeNull();
  });

  it('keeps the shape picked for the video', () => {
    serve(SIGNED_OUT);
    renderAt('/', <HomePage />);
    const square = screen.getByRole('radio', {
      name: t('shapes.option', {
        name: t('shapes.square.name'),
        ratio: '1:1',
        use: t('shapes.square.use'),
      }),
    });
    fireEvent.click(square);
    expect((square as HTMLInputElement).checked).toBe(true);
    expect(sessionStorage.getItem('utu.draft.shape')).toBe('1:1');
  });

  it('takes a signed-in user straight to writing, and lists their newest projects', async () => {
    serve({
      ...SIGNED_IN,
      '/api/projects': {
        body: {
          projects: [
            {
              id: 'p1',
              idea: 'گعدة چاي',
              templateId: 'free',
              status: 'draft',
              title: 'گعدة چاي الصبح',
              createdAt: '2026-12-16T10:00:00.000Z',
            },
          ],
        },
      },
    });
    renderAt('/', <HomePage />);
    const project = await screen.findByRole('link', { name: /گعدة چاي الصبح/ });
    expect(project.getAttribute('href')).toBe('/project/p1');

    fireEvent.change(box(), { target: { value: 'فكرة' } });
    fireEvent.click(screen.getByRole('button', { name: t('start.make') }));
    expect(address()).toBe('/new');
  });
});
