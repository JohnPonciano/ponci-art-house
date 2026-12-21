import Link from "next/link";
import { Avatar, OfficialBadge } from "../Avatar";
import { FollowBtn } from "../diary-client";
import { personName, personLine, isOfficial, type Person } from "@/lib/community";

/** Lista de pessoas com atalho para o perfil e botão de seguir (busca e "Seguindo" vazio). */
export function PeopleList({ people, base, follows, canFollow }: { people: Person[]; base: string; follows: Set<string>; canFollow: boolean }) {
  return (
    <ul className="rn-people">{people.map((a) => (
      <li key={a.id}>
        <Link href={`${base}/u/${a.member_code}`} className="rn-author lg"><Avatar p={a} className="rn-av" />
          <span><b>{personName(a)}<OfficialBadge p={a} /></b><small>{personLine(a)}</small></span></Link>
        {canFollow && a.role === "artist" && !isOfficial(a) && <FollowBtn artistId={a.id} on={follows.has(a.id)} compact />}
      </li>))}
    </ul>
  );
}
