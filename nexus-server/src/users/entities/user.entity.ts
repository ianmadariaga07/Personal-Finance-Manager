import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToMany,
} from 'typeorm';
import { SubAccount } from '../../sub-accounts/entities/sub-account.entity';
import { KyroBox } from '../../kyro-boxes/entities/kyro-box.entity';
import { Card } from '../../cards/entities/card.entity';
import { Contact } from '../../contacts/entities/contact.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;
  @Column({ type: 'varchar', length: 20 })
  name: string;
  @Column({ type: 'varchar', length: 40 })
  lastName: string;
  @Column({ type: 'varchar', length: 50, nullable: true })
  nickname: string;
  @Column({ type: 'varchar', unique: true })
  email: string;
  @Column({ type: 'text', nullable: true })
  avatarUrl: string | null;
  //select:false es para que no traiga la password cuando pida el user
  @Column({ type: 'varchar', select: false })
  password: string;
  @Column({ type: 'bool', default: true })
  isActive: boolean;
  //admin o usuario normal
  @Column('text', { array: true, default: ['user'] })
  roles: string[];

  @CreateDateColumn()
  createdAt: Date;
  @UpdateDateColumn()
  updatedAt: Date;
  @DeleteDateColumn()
  deletedAt: Date;

  @OneToMany(() => SubAccount, (subAccount) => subAccount.user)
  subAccounts: SubAccount[];

  @OneToMany(() => KyroBox, (kyroBox) => kyroBox.user)
  kyroBoxes: KyroBox[];

  @OneToMany(() => Card, (card) => card.user)
  cards: Card[];

  @OneToMany(() => Contact, (contact) => contact.user)
  contacts: Contact[];
}
