/**
 * Rich text editor for item descriptions (Tiptap with the MUI toolbar from mui-tiptap).
 *
 * Note: Tiptap normalizes HTML to its schema. Existing descriptions are therefore reformatted the first
 * time they are edited (text, bold/italic/underline/strike, lists, links, headings survive; e.g. inline
 * styles do not). Merely opening the editor does not change anything: `onChange` is only called on
 * actual edits, and unchanged descriptions are saved byte-identically (see ItemEditor).
 */
import { useMemo } from "react";
import StarterKit from "@tiptap/starter-kit";
import {
  LinkBubbleMenu, LinkBubbleMenuHandler, MenuButtonBold, MenuButtonBulletedList, MenuButtonEditLink, MenuButtonItalic,
  MenuButtonOrderedList, MenuButtonRedo, MenuButtonRemoveFormatting, MenuButtonStrikethrough, MenuButtonUnderline,
  MenuButtonUndo, MenuControlsContainer, MenuDivider, RichTextEditor,
} from "mui-tiptap";
import { useMediaQuery, useTheme } from "@mui/material";

export function DescriptionEditor({ value, onChange }: {
  /** Initial HTML (later changes of this prop are ignored) */
  value: string;
  onChange: (html: string) => void;
}) {
  const phone = useMediaQuery(useTheme().breakpoints.down("sm"));
  const extensions = useMemo(() => [
    StarterKit.configure({
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        // Do not add target/rel/class attributes to every link (the item view adds target itself)
        HTMLAttributes: { target: null, rel: null, class: null },
      },
    }),
    LinkBubbleMenuHandler,
  ], []);
  return (
    <RichTextEditor
      extensions={extensions}
      content={value}
      immediatelyRender
      onUpdate={({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML())}
      renderControls={() => (
        <MenuControlsContainer>
          <MenuButtonBold />
          <MenuButtonItalic />
          <MenuButtonUnderline />
          <MenuButtonStrikethrough />
          <MenuDivider />
          <MenuButtonBulletedList />
          <MenuButtonOrderedList />
          <MenuDivider />
          <MenuButtonEditLink />
          <MenuButtonRemoveFormatting />
          {!phone && (
            <>
              <MenuDivider />
              <MenuButtonUndo />
              <MenuButtonRedo />
            </>
          )}
        </MenuControlsContainer>
      )}
    >
      {() => <LinkBubbleMenu />}
    </RichTextEditor>
  );
}
