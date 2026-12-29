# Markdown in Seedit

Use Markdown to format a post, reply or community description. You can try these examples in the text box and open **Formatting help** to compare the results.

## A quick example

```markdown
**What should we read next?**

* The *first* suggestion
* [The reading list](https://example.org/books)

> Why this one?

It's short. The ending is <spoiler>a surprise</spoiler>.
```

Leave a blank line between paragraphs. Start each list item with `* ` and a quote with `> `. Put a link’s label in square brackets and the full URL in parentheses.

## Formatting a line

| Type this | Result |
| --- | --- |
| `*one*` | *one* |
| `**two**` | **two** |
| `~~old~~` | ~~old~~ |
| `H~2~O` | H<sub>2</sub>O |
| `x^2^` | x<sup>2</sup> |
| `<spoiler>the answer</spoiler> still visible` | Select the hidden part to reveal “the answer”. The last two words stay visible. |

Close a spoiler with `</spoiler>`. Anyone who can read the original text can see what it contains.

## Code

Surround a short expression with backticks, like `` `2 * 3` ``. For a block, leave a blank line first and indent each line by four spaces.

```text
    const total = 2 * 3
    console.log(total)
```

## How Seedit reads Markdown

Seedit uses [CommonMark](https://commonmark.org/help/) with extra formatting for superscript, subscript and spoilers. For text of up to 10,000 characters after link processing, it also enables [GitHub Flavored Markdown](https://github.com/remarkjs/remark-gfm/blob/4.0.1/readme.md) features such as tables and strikethrough. Use two tildes on each side for strikethrough. One tilde on each side makes a subscript.

Seedit filters HTML. In Markdown text, an image such as `![Lake](https://example.org/lake.jpg)` shows its address. Use the post’s link field to share media.

[See the renderer](../src/components/markdown/markdown.tsx) · [See the formatting examples in the app](../src/components/reply-form/reply-form.tsx)
