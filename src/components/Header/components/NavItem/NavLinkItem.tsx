import { memo } from 'react';
import type { NavItemProps } from '../DropNavItem/types.ts';
import { NavItemInner } from './NavItemInner.tsx';
import { NavLink } from './NavLink.tsx';
import { RightArrow } from './RightArrow.tsx';

export const NavLinkItem = memo<NavItemProps>(function NavLinkItem({
  url,
  title,
  Icon,
  Badge,
  onClick,
  end = true,
  mobile = false,
  dropdownItem = false,
  externalLink = false,
}) {
  return (
    <NavLink
      end={end}
      key={url}
      to={url}
      onClick={onClick}
      mobile={mobile}
      dropdownItem={dropdownItem}
    >
      <NavItemInner
        title={title}
        Icon={Icon}
        Badge={Badge}
        Arrow={mobile ? RightArrow : undefined}
        externalLink={externalLink}
      />
    </NavLink>
  );
});
