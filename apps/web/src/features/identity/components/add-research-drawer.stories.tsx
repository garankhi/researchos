import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { AddResearchDrawer } from './add-research-drawer';

const meta = {
  title: 'Identity/Add research',
  component: AddResearchDrawer,
} satisfies Meta<typeof AddResearchDrawer>;

export default meta;

export const Drawer: StoryObj<typeof meta> = {
  args: { onSelectProject: fn() },
  globals: { locale: 'en', colorMode: 'light' },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const trigger = canvas.getByRole('button', { name: 'Add new' });
    const page = within(canvasElement.ownerDocument.body);
    const location = canvasElement.ownerDocument.location;
    const initialUrl = location.href;
    await expect(trigger).toHaveStyle({ borderRadius: '9999px' });
    await userEvent.click(trigger);
    const drawer = await page.findByRole('dialog', {
      name: 'Add your research',
    });
    /*
     * The drawer fades in, so it is in the DOM before it is visible.
     * The wait is here rather than at each later assertion because
     * every later assertion depends on the drawer being settled.
     */
    await waitFor(() => expect(drawer).toBeVisible());
    await expect(drawer).toHaveStyle({ borderRadius: '0px' });
    expect(window.getComputedStyle(drawer).boxShadow).not.toBe('none');
    const backdrop = canvasElement.ownerDocument.querySelector(
      '[data-scope="dialog"][data-part="backdrop"]',
    );
    await expect(backdrop).toHaveStyle({
      backgroundColor: 'rgba(232, 232, 232, 0.92)',
    });

    /*
     * The top level of the drawer holds three entries: Published
     * research (which opens a submenu), Preprint and Records.
     *
     * Each one is enabled, and choosing one leaves the researcher where
     * they were: the drawer stays open and the URL does not change.
     */
    for (const name of [/Preprint/, /Records/]) {
      const option = within(drawer).getByRole('button', { name });
      await expect(option).toBeEnabled();
      await userEvent.click(option);
      await waitFor(() => expect(drawer).toBeVisible());
      expect(location.href).toBe(initialUrl);
    }

    /*
     * The Preprint entry has no screen behind it yet, so clicking it
     * states that plainly instead of silently doing nothing.
     */
    await expect(
      within(drawer).getByText(/Preprints are not available yet/),
    ).toBeVisible();
    expect(location.href).toBe(initialUrl);

    /*
     * Published research opens a submenu, so the way back is the
     * submenu's own "Go back" button.
     */
    await userEvent.click(
      within(drawer).getByRole('button', { name: /Published research/ }),
    );
    await waitFor(() =>
      expect(
        within(drawer).getByRole('button', { name: /Go back/ }),
      ).toBeVisible(),
    );
    await userEvent.click(
      within(drawer).getByRole('button', { name: /Go back/ }),
    );
    await waitFor(() =>
      expect(
        within(drawer).getByRole('button', { name: /Published research/ }),
      ).toBeVisible(),
    );

    /*
     * The project entry is the drawer's other creation, so it has to
     * be reachable by keyboard, and choosing it has to take the drawer
     * down: the researcher is leaving the menu for the creation screen.
     */
    const project = within(drawer).getByRole('button', {
      name: /Research project/,
    });
    await expect(project).toBeEnabled();
    await userEvent.click(project);
    await waitFor(() =>
      expect(
        canvasElement.ownerDocument.querySelector(
          '[data-scope="dialog"][data-part="content"]',
        ),
      ).toBeNull(),
    );
  },
};

export const PublishedResearch: StoryObj<typeof meta> = {
  args: { onSelectArticle: fn() },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole('button', { name: /Add new|Thêm mới/ });
    const categoryName = /Published research|Công trình đã xuất bản/;
    const mainName = /Add your research|Thêm công trình của bạn/;
    await userEvent.click(trigger);
    const main = await page.findByRole('dialog', { name: mainName });
    await userEvent.click(
      within(main).getByRole('button', { name: categoryName }),
    );
    const publications = within(
      await page.findByRole('dialog', { name: categoryName }),
    );
    const back = publications.getByRole('button', { name: /Go back|Quay lại/ });
    await expect(back).toHaveFocus();
    await expect(publications.getByRole('heading')).toHaveStyle({
      position: 'absolute',
    });
    await expect(
      publications.queryByRole('button', { name: /Preprint|Bản tiền ấn phẩm/ }),
    ).not.toBeInTheDocument();

    /*
     * The submenu lists the five kinds of work the platform creates from
     * inside — and only those.
     */
    for (const name of [
      /^(Article|Bài báo)$/,
      /^(Dataset|Bộ dữ liệu)$/,
      /^(Software|Phần mềm)$/,
      /^(Report|Báo cáo)$/,
      /^(Patent|Bằng sáng chế)$/,
    ]) {
      await expect(publications.getByRole('button', { name })).toBeVisible();
    }

    const article = publications.getByRole('button', {
      name: /^(Article|Bài báo)$/,
    });
    // The drawer fades in, so the row is in the DOM before it shows.
    await waitFor(() => expect(article).toBeVisible());

    /*
     * Each kind of work carries its own mark, and the mark is
     * decorative — the name of the kind is the text beside it.
     */
    const icon = article.querySelector('svg');
    await expect(icon).not.toBeNull();
    await expect(icon).toHaveAttribute('aria-hidden', 'true');

    /*
     * The article row closes the drawer without being the drawer's
     * close button.
     *
     * A close trigger stamps its own id and its own absolute
     * positioning onto whatever it wraps, which belongs to the
     * header's close button. A row carrying them lands on top of
     * the header and turns invisible.
     */
    const closeButtons = canvasElement.ownerDocument.querySelectorAll(
      '[data-part="close-trigger"]',
    );
    // Only the header's close button is a close trigger.
    expect(closeButtons).toHaveLength(1);
    await expect(article).not.toHaveAttribute('data-part', 'close-trigger');
    await expect(article).not.toHaveAttribute(
      'id',
      closeButtons[0]?.getAttribute('id') ?? '',
    );

    const chevron = back.previousElementSibling;
    if (!chevron) throw new Error('The Back button needs a separate chevron.');
    await expect(chevron).toHaveAttribute('aria-hidden', 'true');
    await userEvent.click(chevron);
    await waitFor(() => expect(article).toBeVisible());
    await userEvent.click(back);
    const categories = within(
      await page.findByRole('dialog', { name: mainName }),
    );
    await expect(
      categories.getByRole('button', { name: categoryName }),
    ).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await page.findByRole('dialog', { name: categoryName });
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    const reopened = within(
      await page.findByRole('dialog', { name: mainName }),
    );
    await userEvent.click(reopened.getByRole('button', { name: categoryName }));
    await page.findByRole('dialog', { name: categoryName });
  },
};
